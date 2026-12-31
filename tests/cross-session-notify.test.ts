/**
 * Cross-session gates — decision cards (full push) vs background task
 * events (turn/end + error), two independent switches:
 *
 *   - `crossSessionNotify` (the /notify toggle) gates decision cards only:
 *     a non-current session's permission/question card is pushed IN FULL
 *     and answerable directly from WeChat.
 *   - `notifyTaskEvents` (config key, default off) gates background task
 *     completion/error notices for non-current sessions.
 *
 * Covers:
 * - default (both off): non-current card → no push (pending kept);
 *   turn/end & error → no notice
 * - cards on / tasks off: card pushed in full with session label;
 *   turn/end & error stay silent
 * - cards off / tasks on: card silent; turn/end & error notify once
 * - dedupe: same turn/end twice within the 30s window notifies once
 * - current-session turn/end never produces a cross notice
 * - per-user overrides are ignored (single-user: global only)
 * - /notify on|off|status commands toggle the card gate only
 */

import { describe, expect, it, vi, beforeEach } from "vitest";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

const sendTextMessage = vi.fn().mockResolvedValue(undefined);
const sendMediaMessage = vi.fn().mockResolvedValue(undefined);

vi.mock("../src/weixin/send.js", () => ({
  sendTextMessage: (...args: unknown[]) => sendTextMessage(...args),
  sendMediaMessage: (...args: unknown[]) => sendMediaMessage(...args),
  splitText: (text: string, maxLen: number) =>
    text.length <= maxLen ? [text] : [text.slice(0, maxLen), text.slice(maxLen)],
}));

import { WeChatDSHBridge } from "../src/bridge/bridge.js";
import { defaultConfig } from "../src/config.js";
import { MessageType } from "../src/weixin/types.js";

function makeBridgeWithConfig(cards: boolean, tasks: boolean) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-wx-cross-"));
  const ctx: any = {
    get: (name: string) => {
      if (name === "workspaceRegistry") {
        return {
          list: () => [
            { path: "C:\\work", title: "work", sessionIds: ["sess-B"], createdAt: "", id: "ws1" },
          ],
          archivedSessionIds: [],
        };
      }
      if (name === "sessionQuery") {
        return {
          listSessions: async () => [
            { header: { id: "sess-B", cwd: "C:\\work", createdAt: Date.now() }, live: true, persisted: true },
            { header: { id: "sess-A", cwd: "C:\\work", createdAt: Date.now() }, live: true, persisted: true },
          ],
          readTitle: async (id: string) => ({ title: id === "sess-B" ? "后台任务" : "当前会话" }),
          listEvents: async () => [],
        };
      }
      return undefined;
    },
    on: () => () => {},
  };
  const cfg = defaultConfig();
  cfg.storageDir = dir;
  cfg.crossSessionNotify = cards;
  cfg.notifyTaskEvents = tasks;
  const bridge = new WeChatDSHBridge(ctx, cfg);
  // Seed users
  const state: any = (bridge as any).state;
  state.ensureUser("u1", "C:\\work");
  state.update("u1", { sessionId: "sess-A" });
  // Ensure watchedSessions includes sess-B for turn/end recipient resolution.
  state.watchSession("u1", "sess-B");
  (bridge as any).token = { baseUrl: "https://x", token: "t" };
  // Card/task labels use the cheap title path (`ops.readSessionTitle`), not
  // host `sessionQuery.readTitle()`.
  (bridge as any).ops.readSessionTitle = async (id: string) =>
    id === "sess-B" ? "后台任务" : "当前会话";
  return bridge as any;
}

function flushTicks(): Promise<void> {
  return new Promise<void>((r) => setImmediate(r));
}

function approvalFrame(rpcId: string, approvalId: string, sessionId = "sess-B") {
  return {
    type: "server-request",
    rpcId,
    method: "approval/requested",
    payload: { type: "approval/requested", sessionId, approvalId, toolName: "pwsh" },
  };
}

function questionFrame(rpcId: string, sessionId = "sess-B") {
  return {
    type: "server-request",
    rpcId,
    method: "question/requested",
    payload: {
      type: "question/requested",
      sessionId,
      questions: [{ id: "q1", question: "Continue?", options: [{ label: "Yes" }] }],
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  sendTextMessage.mockResolvedValue(undefined);
  sendMediaMessage.mockResolvedValue(undefined);
});

describe("cross-session gates: default off (both switches)", () => {
  it("non-current turn/end produces no notice when tasks off", async () => {
    const bridge = makeBridgeWithConfig(false, false);
    bridge.handleSessionEvent("sess-B", {
      type: "assistant/message",
      time: Date.now(),
      data: { message: { content: [{ type: "text", text: "hello from B" }] } },
    });
    bridge.handleSessionEvent("sess-B", { type: "turn/end", time: Date.now(), data: {} });
    await flushTicks();
    await new Promise((r) => setTimeout(r, 10));
    const calls = sendTextMessage.mock.calls.map((c: any) => c[1] as string);
    const cross = calls.filter((t: string) => t.includes("任务已完成"));
    expect(cross).toHaveLength(0);
  });

  it("non-current error produces no notice when tasks off", async () => {
    const bridge = makeBridgeWithConfig(false, false);
    bridge.handleAgentError("sess-B", new Error("boom"));
    await flushTicks();
    const calls = sendTextMessage.mock.calls.map((c: any) => c[1] as string);
    expect(calls.filter((t: string) => t.includes("任务报错"))).toHaveLength(0);
  });

  it("non-current card produces no push when cards off (but pending kept)", async () => {
    const bridge = makeBridgeWithConfig(false, false);
    bridge.handleMuxFrame(approvalFrame("r1", "ap1"));
    await flushTicks();
    expect(sendTextMessage.mock.calls.length).toBe(0);
    expect(bridge.pendingApprovals.get("u1")?.length).toBe(1);
    expect(bridge.pushedCardRpcIds.get("u1")?.has("r1") ?? false).toBe(false);
  });
});

describe("cross-session gates: cards on, tasks off", () => {
  it("non-current question card is pushed in full with the session label", async () => {
    const bridge = makeBridgeWithConfig(true, false);
    bridge.handleMuxFrame(questionFrame("q-rpc"));
    await flushTicks();
    await new Promise((r) => setTimeout(r, 10));
    const texts = sendTextMessage.mock.calls.map((c: any) => c[1] as string);
    const card = texts.find((t: string) => t.includes("Continue?"));
    expect(card).toBeDefined();
    expect(card).toContain("❓ 提问");
    expect(card).toContain("📂");
    expect(card).toContain("后台任务");
    expect(bridge.pushedCardRpcIds.get("u1")?.has("q-rpc")).toBe(true);
  });

  it("non-current approval card is pushed in full with the P{n} note", async () => {
    const bridge = makeBridgeWithConfig(true, false);
    bridge.handleMuxFrame(approvalFrame("a-rpc", "ap-1"));
    await flushTicks();
    await new Promise((r) => setTimeout(r, 10));
    const texts = sendTextMessage.mock.calls.map((c: any) => c[1] as string);
    const card = texts.find((t: string) => t.includes("pwsh"));
    expect(card).toBeDefined();
    expect(card).toContain("权限");
    expect(card).toContain("❗来自其他会话 — 回复 P1=1 允许 / P1=2 拒绝；关闭 P1=/rq");
    // The reply instruction lives in the card body only; no duplicated footer.
    expect(card!.match(/P1=1 允许/g)).toHaveLength(1);
    expect(card).not.toContain("与 DSH 界面同款卡片");
  });

  it("turn/end and error stay silent while tasks are off", async () => {
    const bridge = makeBridgeWithConfig(true, false);
    bridge.handleSessionEvent("sess-B", { type: "turn/end", time: Date.now(), data: {} });
    bridge.handleAgentError("sess-B", new Error("boom"));
    await flushTicks();
    await new Promise((r) => setTimeout(r, 10));
    const texts = sendTextMessage.mock.calls.map((c: any) => c[1] as string);
    expect(texts.some((t: string) => t.includes("任务已完成"))).toBe(false);
    expect(texts.some((t: string) => t.includes("任务报错"))).toBe(false);
  });
});

describe("cross-session gates: cards off, tasks on", () => {
  it("non-current turn/end produces one notice with workspace/session label", async () => {
    const bridge = makeBridgeWithConfig(false, true);
    bridge.handleSessionEvent("sess-B", {
      type: "assistant/message",
      time: Date.now(),
      data: { message: { content: [{ type: "text", text: "result preview text" }] } },
    });
    bridge.handleSessionEvent("sess-B", { type: "turn/end", time: Date.now(), data: {} });
    await flushTicks();
    await new Promise((r) => setTimeout(r, 10));
    const texts = sendTextMessage.mock.calls.map((c: any) => c[1] as string);
    const cross = texts.filter((t: string) => t.includes("任务已完成"));
    expect(cross).toHaveLength(1);
    expect(cross[0]).toContain("📂");
    expect(cross[0]).toContain("后台任务");
    expect(cross[0]).toContain("/s list 查询编号");
    expect(cross[0]).toContain("/s switch <编号>");
  });

  it("non-current error produces one notice", async () => {
    const bridge = makeBridgeWithConfig(false, true);
    bridge.handleAgentError("sess-B", new Error("boom error"));
    await flushTicks();
    const texts = sendTextMessage.mock.calls.map((c: any) => c[1] as string);
    const error = texts.find((t: string) => t.includes("任务报错") && t.includes("后台任务"));
    expect(error).toBeDefined();
    expect(error).toContain("/s list 查询编号");
    expect(error).toContain("/s switch <编号>");
  });

  it("non-current card stays silent while cards are off (but pending kept)", async () => {
    const bridge = makeBridgeWithConfig(false, true);
    bridge.handleMuxFrame(questionFrame("q-rpc"));
    await flushTicks();
    expect(sendTextMessage.mock.calls.length).toBe(0);
    expect(bridge.pendingQuestions.get("u1")?.length).toBe(1);
  });
});

describe("cross-session gates: both on", () => {
  it("card push and task notice coexist", async () => {
    const bridge = makeBridgeWithConfig(true, true);
    bridge.handleMuxFrame(questionFrame("q-rpc"));
    bridge.handleSessionEvent("sess-B", { type: "turn/end", time: Date.now(), data: {} });
    await flushTicks();
    await new Promise((r) => setTimeout(r, 10));
    const texts = sendTextMessage.mock.calls.map((c: any) => c[1] as string);
    expect(texts.some((t: string) => t.includes("Continue?"))).toBe(true);
    expect(texts.some((t: string) => t.includes("任务已完成"))).toBe(true);
  });
});

describe("cross-session recipient resolution uses the host's path canon", () => {
  /**
   * The workspace/cwd lookup is a fallback used only when the session is not
   * in anyone's `watchedSessions` — exactly the path this test drives.
   * Real directories are required: the canon is `fs.promises.realpath`, and
   * a fake `C:\...` spelling would not normalize on the Linux CI runner.
   *
   * Two users make the assertion discriminating: `state.all()[0]` is the
   * last-resort recipient, so a failed cwd match would silently deliver the
   * notice to the wrong person instead of failing loudly.
   */
  function makeBridgeForCwd(opts: {
    workspacePath: string;
    sessionCwd: string;
    users: Array<{ id: string; cwd: string }>;
    /**
     * Workspace session accounting. Defaults to accounting the session, which
     * lets the `sessionIds.includes(...)` fallback resolve the owner; pass
     * `[]` to force the decision through the cwd/path comparison alone.
     */
    workspaceSessionIds?: string[];
    /** DSH 0.4: the workspace's default-environment directory resources (no `path`). */
    dsh04Resources?: Array<{ kind: string; path: string }>;
  }) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-wx-recip-"));
    const ctx: any = {
      get: (name: string) => {
        if (name === "workspaceRegistry") {
          const workspace = opts.dsh04Resources
            ? {
                id: "ws1",
                title: "ws",
                sessionIds: opts.workspaceSessionIds ?? ["sess-B"],
                createdAt: "",
                defaultEnvironmentId: "env1",
              }
            : {
                path: opts.workspacePath,
                title: "ws",
                sessionIds: opts.workspaceSessionIds ?? ["sess-B"],
                createdAt: "",
                id: "ws1",
              };
          const registry: Record<string, unknown> = { list: () => [workspace], archivedSessionIds: [] };
          if (opts.dsh04Resources) {
            registry.environments = {
              mainDirectory: () => opts.dsh04Resources!.find((r) => r.kind === "dir")?.path,
              get: () => ({ id: "env1", resources: opts.dsh04Resources }),
              require: () => ({ id: "env1", resources: opts.dsh04Resources }),
            };
          }
          return registry;
        }
        if (name === "sessionQuery") {
          return {
            listSessions: async () => [
              { header: { id: "sess-B", cwd: opts.sessionCwd, createdAt: Date.now() }, live: true, persisted: true },
            ],
            readTitle: async () => ({ title: "后台任务" }),
            listEvents: async () => [],
          };
        }
        return undefined;
      },
      on: () => () => {},
    };
    const cfg = defaultConfig();
    cfg.storageDir = dir;
    cfg.notifyTaskEvents = true;
    const bridge = new WeChatDSHBridge(ctx, cfg) as any;
    for (const u of opts.users) {
      bridge.state.ensureUser(u.id, u.cwd);
      // Bound to a DIFFERENT session so the "skip the current session" guard
      // in the notifier never suppresses the notice.
      bridge.state.update(u.id, { sessionId: `bound-${u.id}` });
      // Deliberately do NOT watch sess-B: that shortcut would bypass the
      // workspace/cwd resolution under test.
    }
    bridge.token = { baseUrl: "https://x", token: "t" };
    bridge.ops.readSessionTitle = async () => "后台任务";
    return bridge;
  }

  function completionNotices(): Array<{ to: string; text: string }> {
    return sendTextMessage.mock.calls
      .map((c: any) => ({ to: c[0] as string, text: c[1] as string }))
      .filter((c) => c.text.includes("任务已完成"));
  }

  /**
   * Poll until `predicate` holds or the deadline passes.
   *
   * The notice path is fire-and-forget (`void (async () => …)()`) and now
   * performs real filesystem I/O — `fs.promises.realpath` per distinct cwd —
   * so a fixed sleep loses the race under load. Polling for the outcome is
   * deterministic; the assertion that follows still checks the exact
   * recipient.
   */
  async function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (predicate()) return;
      await new Promise((r) => setTimeout(r, 5));
    }
  }

  it("notifies the user whose cwd matches, not the first-known-user fallback", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-wx-recip-"));
    const unrelated = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-wx-recip-"));
    const bridge = makeBridgeForCwd({
      workspacePath: dir,
      sessionCwd: dir,
      // u1 is inserted first (so it is the all()[0] fallback) but owns an
      // unrelated directory; u2 owns the workspace, spelled differently.
      users: [
        { id: "u1", cwd: unrelated },
        { id: "u2", cwd: `${dir}${path.sep}` },
      ],
    });
    bridge.handleSessionEvent("sess-B", { type: "turn/end", time: Date.now(), data: {} });
    await waitFor(() => completionNotices().length > 0);
    const notices = completionNotices();
    expect(notices.map((n) => n.to)).toEqual(["u2"]);
  });

  it("notifies the matching user when the SESSION cwd is the respelled one", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-wx-recip-"));
    const unrelated = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-wx-recip-"));
    const bridge = makeBridgeForCwd({
      workspacePath: dir,
      // Trailing separator: `path.join(dir, ".")` would collapse it before
      // the comparison ever runs, hiding the spelling difference.
      sessionCwd: `${dir}${path.sep}`,
      users: [
        { id: "u1", cwd: unrelated },
        { id: "u2", cwd: dir },
      ],
      // No session accounting: the cwd comparison is the ONLY way to find the
      // owning workspace, so this isolates the path canon from the
      // `sessionIds` fallback.
      workspaceSessionIds: [],
    });
    bridge.handleSessionEvent("sess-B", { type: "turn/end", time: Date.now(), data: {} });
    await waitFor(() => completionNotices().length > 0);
    expect(completionNotices().map((n) => n.to)).toEqual(["u2"]);
  });

  it("falls back to the first known user when no workspace owns the cwd", async () => {
    // Guards the deliberate last-resort path (single-user deployments), which
    // must stay reachable when the cwd genuinely matches nothing.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-wx-recip-"));
    const other = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-wx-recip-"));
    const bridge = makeBridgeForCwd({
      workspacePath: dir,
      sessionCwd: other,
      users: [{ id: "u1", cwd: other }],
    });
    bridge.handleSessionEvent("sess-B", { type: "turn/end", time: Date.now(), data: {} });
    await waitFor(() => completionNotices().length > 0);
    expect(completionNotices().map((n) => n.to)).toEqual(["u1"]);
  });

  it("uses the 0.4 default environment's directories when the workspace has no path", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-wx-recip-"));
    const unrelated = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-wx-recip-"));
    const bridge = makeBridgeForCwd({
      workspacePath: "C:\\ignored",
      sessionCwd: dir,
      users: [
        { id: "u1", cwd: unrelated },
        { id: "u2", cwd: dir },
      ],
      // No session accounting: the 0.4 environment directory is the only way
      // to find the owning workspace (the workspace has no `path` at all).
      workspaceSessionIds: [],
      dsh04Resources: [
        { kind: "dir", path: dir },
        { kind: "file", path: path.join(dir, "README.md") },
      ],
    });
    bridge.handleSessionEvent("sess-B", { type: "turn/end", time: Date.now(), data: {} });
    await waitFor(() => completionNotices().length > 0);
    expect(completionNotices().map((n) => n.to)).toEqual(["u2"]);
  });
});

describe("cross-session task dedupe", () => {
  it("same turn/end twice notifies only once within the 30s window", async () => {
    const bridge = makeBridgeWithConfig(false, true);
    bridge.handleSessionEvent("sess-B", { type: "turn/end", time: Date.now(), data: {} });
    await flushTicks();
    await new Promise((r) => setTimeout(r, 10));
    bridge.handleSessionEvent("sess-B", { type: "turn/end", time: Date.now(), data: {} });
    await flushTicks();
    const cross = sendTextMessage.mock.calls.map((c: any) => c[1] as string).filter((t: string) => t.includes("任务已完成"));
    expect(cross).toHaveLength(1);
  });

  it("current session turn/end does not trigger a cross-session notice", async () => {
    const bridge = makeBridgeWithConfig(false, true);
    // sess-A is current for u1
    bridge.handleSessionEvent("sess-A", { type: "turn/end", time: Date.now(), data: {} });
    await flushTicks();
    const cross = sendTextMessage.mock.calls.map((c: any) => c[1] as string).filter((t: string) => t.includes("任务已完成"));
    expect(cross).toHaveLength(0);
  });
});

describe("cross-session gates: per-user override (single-user: global only)", () => {
  it("global cards off + per-user on → still does NOT push (per-user ignored)", async () => {
    const bridge = makeBridgeWithConfig(false, false);
    (bridge as any).state.update("u1", { crossSessionNotify: "on" });
    bridge.handleMuxFrame(questionFrame("q-rpc"));
    await flushTicks();
    expect(sendTextMessage.mock.calls.length).toBe(0);
  });

  it("global cards on + per-user off → still pushes (per-user ignored)", async () => {
    const bridge = makeBridgeWithConfig(true, false);
    (bridge as any).state.update("u1", { crossSessionNotify: "off" });
    bridge.handleMuxFrame(questionFrame("q-rpc"));
    await flushTicks();
    await new Promise((r) => setTimeout(r, 10));
    const texts = sendTextMessage.mock.calls.map((c: any) => c[1] as string);
    expect(texts.some((t: string) => t.includes("Continue?"))).toBe(true);
  });
});

describe("/notify command", () => {
  it("parses /notify on|off|status and /notify tasks on|off", async () => {
    const { parseNotifyCommand } = await import("../src/bridge/slash.js");
    expect(parseNotifyCommand("/notify")).toEqual({ kind: "status" });
    expect(parseNotifyCommand("/notify status")).toEqual({ kind: "status" });
    expect(parseNotifyCommand("/notify on")).toEqual({ kind: "on" });
    expect(parseNotifyCommand("/notify off")).toEqual({ kind: "off" });
    expect(parseNotifyCommand("/watch on")).toEqual({ kind: "on" });
    expect(parseNotifyCommand("/notice off")).toEqual({ kind: "off" });
    expect(parseNotifyCommand("/notify tasks on")).toEqual({ kind: "tasks-on" });
    expect(parseNotifyCommand("/notify task off")).toEqual({ kind: "tasks-off" });
  });

  it("/notify on updates only the card gate; status shows both gates", async () => {
    const bridge = makeBridgeWithConfig(false, true);
    const anyBridge: any = bridge;
    await anyBridge.handleMessage({
      message_type: MessageType.USER,
      from_user_id: "u1",
      context_token: "tok",
      item_list: [{ type: 1, text_item: { text: "/notify on" } }],
    });
    expect((anyBridge as any).config.crossSessionNotify).toBe(true);
    expect((anyBridge as any).config.notifyTaskEvents).toBe(true);
    expect(sendTextMessage.mock.calls.some((c: any) => (c[1] as string).includes("已开启"))).toBe(true);
    sendTextMessage.mockClear();
    await anyBridge.handleMessage({
      message_type: MessageType.USER,
      from_user_id: "u1",
      context_token: "tok",
      item_list: [{ type: 1, text_item: { text: "/notify status" } }],
    });
    const statusText = sendTextMessage.mock.calls.map((c: any) => c[1] as string).join("\n");
    expect(statusText).toContain("跨会话决策推送: on");
    expect(statusText).toContain("跨会话任务完成提醒: on");
  });

  it("/notify on flushes unseen background cards", async () => {
    const bridge = makeBridgeWithConfig(false, false);
    const anyBridge: any = bridge;
    anyBridge.handleMuxFrame(questionFrame("q-rpc"));
    await flushTicks();
    expect(sendTextMessage.mock.calls.length).toBe(0);
    await anyBridge.handleMessage({
      message_type: MessageType.USER,
      from_user_id: "u1",
      context_token: "tok",
      item_list: [{ type: 1, text_item: { text: "/notify on" } }],
    });
    await flushTicks();
    await new Promise((r) => setTimeout(r, 10));
    const texts = sendTextMessage.mock.calls.map((c: any) => c[1] as string);
    expect(texts.some((t: string) => t.includes("Continue?"))).toBe(true);
    expect(anyBridge.pushedCardRpcIds.get("u1")?.has("q-rpc")).toBe(true);
  });

  it("/notify off leaves the task gate untouched", async () => {
    const bridge = makeBridgeWithConfig(true, true);
    const anyBridge: any = bridge;
    await anyBridge.handleMessage({
      message_type: MessageType.USER,
      from_user_id: "u1",
      context_token: "tok",
      item_list: [{ type: 1, text_item: { text: "/notify off" } }],
    });
    expect((anyBridge as any).config.crossSessionNotify).toBe(false);
    expect((anyBridge as any).config.notifyTaskEvents).toBe(true);
  });

  it("/notify tasks on|off toggles only the task gate", async () => {
    const bridge = makeBridgeWithConfig(true, false);
    const anyBridge: any = bridge;
    await anyBridge.handleMessage({
      message_type: MessageType.USER,
      from_user_id: "u1",
      context_token: "tok",
      item_list: [{ type: 1, text_item: { text: "/notify tasks on" } }],
    });
    expect(anyBridge.config.crossSessionNotify).toBe(true);
    expect(anyBridge.config.notifyTaskEvents).toBe(true);
    await anyBridge.handleMessage({
      message_type: MessageType.USER,
      from_user_id: "u1",
      context_token: "tok",
      item_list: [{ type: 1, text_item: { text: "/notify tasks off" } }],
    });
    expect(anyBridge.config.crossSessionNotify).toBe(true);
    expect(anyBridge.config.notifyTaskEvents).toBe(false);
  });
});

function wechatText(text: string) {
  return {
    message_type: MessageType.USER,
    from_user_id: "u1",
    context_token: "tok",
    item_list: [{ type: 1, text_item: { text } }],
  };
}

describe("inbound intercept follows the decision gate", () => {
  it("gate off: a hidden background question does not swallow current-session chat", async () => {
    const bridge = makeBridgeWithConfig(false, false);
    bridge.handleMuxFrame(questionFrame("q-rpc"));
    const card = bridge.pendingQuestions.get("u1")![0]!;
    let answered = false;
    card.settleWechat = () => {
      answered = true;
    };
    sendTextMessage.mockClear();
    await bridge.handleMessage(wechatText("好的继续"));
    expect(answered).toBe(false);
    expect(bridge.pendingQuestions.get("u1")?.length).toBe(1);
    const texts = sendTextMessage.mock.calls.map((c: any) => c[1] as string);
    expect(texts.some((t: string) => t.includes("提问卡待处理"))).toBe(false);
  });

  it("gate on: a lone background question does not swallow a bare reply", async () => {
    const bridge = makeBridgeWithConfig(true, false);
    bridge.handleMuxFrame(questionFrame("q-rpc"));
    const card = bridge.pendingQuestions.get("u1")![0]!;
    let answered = false;
    card.settleWechat = () => {
      answered = true;
    };
    await bridge.handleMessage(wechatText("1"));
    expect(answered).toBe(false);
    expect(bridge.pendingQuestions.get("u1")?.length).toBe(1);
  });

  it("gate on: P1= custom text answers a background plan card even if a current approval is pending", async () => {
    const bridge = makeBridgeWithConfig(true, false);
    bridge.handleMuxFrame(questionFrame("q-plan", "sess-B"));
    bridge.handleMuxFrame(approvalFrame("a-cur", "ap-cur", "sess-A"));
    const q = bridge.pendingQuestions.get("u1")![0]!;
    const answers: unknown[] = [];
    q.settleWechat = (a: unknown) => answers.push(a);
    const ap = bridge.pendingApprovals.get("u1")![0]!;
    let approvalHit = false;
    ap.settleWechat = () => {
      approvalHit = true;
    };
    await bridge.handleMessage(wechatText("P1=我的意思不是退出plan"));
    expect(approvalHit).toBe(false);
    expect(answers).toHaveLength(1);
    const item = (answers[0] as { answers: Array<{ custom?: string; selected: string[] }> }).answers[0]!;
    expect(item.custom ?? item.selected.join("")).toContain("我的意思不是退出plan");
    expect(bridge.pendingQuestions.get("u1") ?? []).toHaveLength(0);
    expect(bridge.pendingApprovals.get("u1")?.length).toBe(1);
  });

  it("gate on: P1= answers a background question without switching", async () => {
    const bridge = makeBridgeWithConfig(true, false);
    bridge.handleMuxFrame(questionFrame("q-rpc"));
    const card = bridge.pendingQuestions.get("u1")![0]!;
    const answers: unknown[] = [];
    card.settleWechat = (a: unknown) => answers.push(a);
    await bridge.handleMessage(wechatText("P1=1"));
    expect(answers).toHaveLength(1);
    expect(bridge.pendingQuestions.get("u1") ?? []).toHaveLength(0);
  });

  it("gate on: P1=/rq closes that question card", async () => {
    const bridge = makeBridgeWithConfig(true, false);
    bridge.handleMuxFrame(questionFrame("q-rpc"));
    const card = bridge.pendingQuestions.get("u1")![0]!;
    const cancelled: unknown[] = [];
    card.cancelWechat = (r: unknown) => cancelled.push(r);
    await bridge.handleMessage(wechatText("P1=/rq"));
    expect(cancelled).toHaveLength(1);
    expect(bridge.pendingQuestions.get("u1") ?? []).toHaveLength(0);
    const texts = sendTextMessage.mock.calls.map((c: any) => c[1] as string);
    expect(texts.some((t: string) => t.includes("已关闭提问卡 P1"))).toBe(true);
  });

  it("gate on: bare 1 answers only the current session's approval", async () => {
    const bridge = makeBridgeWithConfig(true, false);
    bridge.handleMuxFrame(approvalFrame("a-cur", "ap-cur", "sess-A"));
    bridge.handleMuxFrame(approvalFrame("a-bg", "ap-bg", "sess-B"));
    const cur = bridge.pendingApprovals.get("u1")!.find((c: any) => c.rpcId === "a-cur")!;
    const bg = bridge.pendingApprovals.get("u1")!.find((c: any) => c.rpcId === "a-bg")!;
    let currentAnswered = false;
    let bgAnswered = false;
    cur.settleWechat = () => {
      currentAnswered = true;
    };
    bg.settleWechat = () => {
      bgAnswered = true;
    };
    await bridge.handleMessage(wechatText("1"));
    expect(currentAnswered).toBe(true);
    expect(bgAnswered).toBe(false);
    expect(bridge.pendingApprovals.get("u1")?.map((c: any) => c.rpcId)).toEqual(["a-bg"]);
  });

  it("gate on: P1=/rq closes that approval card", async () => {
    const bridge = makeBridgeWithConfig(true, false);
    bridge.handleMuxFrame(approvalFrame("a-bg", "ap-bg"));
    const card = bridge.pendingApprovals.get("u1")![0]!;
    const outcomes: string[] = [];
    card.settleWechat = (o: string) => outcomes.push(o);
    await bridge.handleMessage(wechatText("P1=/rq"));
    expect(outcomes).toEqual(["rejected"]);
    expect(bridge.pendingApprovals.get("u1") ?? []).toHaveLength(0);
  });

  it("/status splits current vs cross-session pending cards", async () => {
    const bridge = makeBridgeWithConfig(true, false);
    bridge.handleMuxFrame(questionFrame("q-cur", "sess-A"));
    bridge.handleMuxFrame(approvalFrame("a-bg", "ap-bg", "sess-B"));
    sendTextMessage.mockClear();
    await bridge.handleMessage(wechatText("/status"));
    const statusText = sendTextMessage.mock.calls.map((c: any) => c[1] as string).join("\n");
    expect(statusText).toContain("🔴 • 待处理(当前): 1 张提问卡");
    expect(statusText).toContain("🔴 • 待处理(跨会话): 1 张权限卡（用 P{n}= 回复）");
  });

  it("/rq closes only current-session cards, not background ones", async () => {
    const bridge = makeBridgeWithConfig(true, false);
    bridge.handleMuxFrame(questionFrame("q-cur", "sess-A"));
    bridge.handleMuxFrame(approvalFrame("a-bg", "ap-bg", "sess-B"));
    const cur = bridge.pendingQuestions.get("u1")![0]!;
    const cancelled: unknown[] = [];
    cur.cancelWechat = (r: unknown) => cancelled.push(r);
    await bridge.handleMessage(wechatText("/rq"));
    expect(cancelled).toHaveLength(1);
    expect(bridge.pendingQuestions.get("u1") ?? []).toHaveLength(0);
    expect(bridge.pendingApprovals.get("u1")?.length).toBe(1);
  });

  it("gate off: /rq does not reject a hidden background approval", async () => {
    const bridge = makeBridgeWithConfig(false, false);
    bridge.handleMuxFrame(approvalFrame("a-bg", "ap-bg"));
    expect(bridge.pendingApprovals.get("u1")?.length).toBe(1);
    await bridge.handleMessage(wechatText("/rq"));
    expect(bridge.pendingApprovals.get("u1")?.length).toBe(1);
  });
});

/**
 * The quoted excerpt in a cross-session completion notice.
 *
 * Two things were wrong with a head slice: the CONCLUSION of an assistant
 * message is at its END (the head is preamble, shown exactly when the notice
 * matters most), and raw prose can quote a credential the model was shown.
 */
describe("cross-session completion preview", () => {
  const FIRST_WORDS = "先看看这个文件的结构然后再决定怎么做";
  const LAST_WORDS = "最终结论：缓存层已经修好了。";
  const longText = `${FIRST_WORDS}${"中间过程".repeat(30)}${LAST_WORDS}`;

  async function completionText(bridge: any, text: string): Promise<string> {
    bridge.handleSessionEvent("sess-B", {
      type: "assistant/message",
      time: Date.now(),
      data: { message: { content: [{ type: "text", text }] } },
    });
    bridge.handleSessionEvent("sess-B", { type: "turn/end", time: Date.now(), data: {} });
    await flushTicks();
    await new Promise((r) => setTimeout(r, 10));
    const notices = sendTextMessage.mock.calls
      .map((c: any) => c[1] as string)
      .filter((t: string) => t.includes("任务已完成"));
    expect(notices).toHaveLength(1);
    return notices[0]!;
  }

  it("quotes the TAIL of the message, not the head", async () => {
    const bridge = makeBridgeWithConfig(false, true);
    const notice = await completionText(bridge, longText);
    expect(notice).toContain(LAST_WORDS);
    expect(notice).not.toContain(FIRST_WORDS);
  });

  it("measures the tail in code points, never half a surrogate pair", async () => {
    const bridge = makeBridgeWithConfig(false, true);
    const emoji = "👋".repeat(120);
    const notice = await completionText(bridge, `${"x".repeat(200)}${emoji}`);
    expect(notice).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    expect(notice).not.toMatch(/(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
    // …and the truncation marker survives: it must come from the code-point
    // walk, not from comparing code points against UTF-16 units.
    expect(notice).toContain("…");
  });

  it("masks a credential quoted in the excerpt", async () => {
    const bridge = makeBridgeWithConfig(false, true);
    const notice = await completionText(
      bridge,
      `${"x".repeat(200)} failure was Authorization: Bearer abcDEF1234567890`,
    );
    expect(notice).toContain("Bearer ***");
    expect(notice).not.toContain("abcDEF1234567890");
  });

  it("leaves a short message's own words intact (no head truncation)", async () => {
    const bridge = makeBridgeWithConfig(false, true);
    const notice = await completionText(bridge, "一句话结论");
    expect(notice).toContain("> 一句话结论");
  });
});

/**
 * `notifyTaskFullReply` — how MUCH of the finished answer the notice carries.
 *
 * The default is the 80-character tail: one glanceable card. With the switch
 * on, the whole answer travels with the notice — including the middle the tail
 * excerpt deliberately drops, and including content a 400-char answer would
 * otherwise lose entirely.
 */
describe("notifyTaskFullReply — full answer vs tail summary", () => {
  const HEAD = "开头：我先把缓存层的读写路径看了一遍。";
  const MIDDLE = "中间：找到两处键没经过序列化就直接拼进 URL。";
  const TAIL = "结论：两处都改成 URLSearchParams，测试全绿。";
  // Must exceed PREVIEW_CHARS (80) or the "tail" IS the whole message and the
  // default case proves nothing about truncation. FILLER also pushes MIDDLE
  // outside the tail window, so its absence in the default notice is a real
  // assertion rather than a coincidence.
  const FILLER = "顺手把相关的空值和编码分支也补了测试。".repeat(5);
  const longText = `${HEAD}${MIDDLE}${FILLER}${TAIL}`;

  function enableFull(bridge: any): any {
    bridge.config.notifyTaskFullReply = true;
    return bridge;
  }

  /** Drive one assistant message + turn/end and return the completion notice. */
  async function noticeFor(bridge: any, text: string): Promise<string> {
    bridge.handleSessionEvent("sess-B", {
      type: "assistant/message",
      time: Date.now(),
      data: { message: { content: [{ type: "text", text }] } },
    });
    bridge.handleSessionEvent("sess-B", { type: "turn/end", time: Date.now(), data: {} });
    await flushTicks();
    await new Promise((r) => setTimeout(r, 10));
    const notices = sendTextMessage.mock.calls
      .map((c: any) => c[1] as string)
      .filter((t: string) => t.includes("任务已完成"));
    expect(notices).toHaveLength(1);
    return notices[0]!;
  }

  it("defaults off, so an untouched install keeps the 80-char tail", async () => {
    // The upgrade contract: a new key must not change what existing installs
    // send. `defaultConfig()` is the authority the panel and the composition
    // row both resolve against.
    expect(defaultConfig().notifyTaskFullReply).toBe(false);
    const bridge = makeBridgeWithConfig(false, true);
    expect(bridge.config.notifyTaskFullReply).toBe(false);
    const notice = await noticeFor(bridge, longText);
    expect(notice).toContain(TAIL);
    expect(notice).not.toContain(HEAD);
    expect(notice).not.toContain(MIDDLE);
  });

  it("on: the whole answer is in the notice, head and middle included", async () => {
    const bridge = enableFull(makeBridgeWithConfig(false, true));
    const notice = await noticeFor(bridge, longText);
    expect(notice).toContain(HEAD);
    expect(notice).toContain(MIDDLE);
    expect(notice).toContain(TAIL);
    // Still a completion notice: the session label and the pointer survive.
    expect(notice).toContain("📂");
    expect(notice).toContain("✅ 任务已完成");
    expect(notice).toContain("/s list 查询编号");
    expect(notice).toContain("/s switch <编号>");
  });

  it("on: a 2000-char answer is carried whole, not truncated to the tail", async () => {
    const bridge = enableFull(makeBridgeWithConfig(false, true));
    const long = `起点标记${"中间内容".repeat(300)}终点标记`;
    const notice = await noticeFor(bridge, long);
    expect(notice).toContain("起点标记");
    expect(notice).toContain("终点标记");
  });

  it("on: commit SHAs and digests in a real answer survive (no over-masking)", async () => {
    // `maskSecrets`' generic hex/base64 rules exist for snippets; applied to a
    // whole answer they would replace every SHA. The full-reply path therefore
    // masks with `maskCredentials`.
    const bridge = enableFull(makeBridgeWithConfig(false, true));
    const sha = "3f2a9c1d8b7e6f5a4c3b2d1e0f9a8b7c6d5e4f3a";
    const notice = await noticeFor(bridge, `修复已完成，commit ${sha} 已提交。`);
    expect(notice).toContain(sha);
  });

  it("on: a real credential in the answer is still masked", async () => {
    const bridge = enableFull(makeBridgeWithConfig(false, true));
    const notice = await noticeFor(
      bridge,
      `配置里那行是 Authorization: Bearer abcDEF1234567890 ，记得换掉。`,
    );
    expect(notice).toContain("Bearer ***");
    expect(notice).not.toContain("abcDEF1234567890");
  });

  it("off: the switch cannot resurrect a disabled notice gate", async () => {
    // `notifyTaskFullReply` is presentation only: with the task gate off it
    // must produce no notice at all, in either state.
    const bridge = enableFull(makeBridgeWithConfig(false, false));
    expect(bridge.notifyTaskFullReplyEnabled()).toBe(false);
    bridge.handleSessionEvent("sess-B", { type: "turn/end", time: Date.now(), data: {} });
    await flushTicks();
    await new Promise((r) => setTimeout(r, 10));
    const texts = sendTextMessage.mock.calls.map((c: any) => c[1] as string);
    expect(texts.some((t) => t.includes("任务已完成"))).toBe(false);
  });

  it("on: /status shows the detail level and /notify status agrees", async () => {
    const bridge = enableFull(makeBridgeWithConfig(false, true));
    sendTextMessage.mockClear();
    await bridge.handleMessage(wechatText("/notify status"));
    const notifyText = sendTextMessage.mock.calls.map((c: any) => c[1] as string).join("\n");
    expect(notifyText).toContain("跨会话任务完成提醒: on");
    expect(notifyText).toContain("full");

    sendTextMessage.mockClear();
    await bridge.handleMessage(wechatText("/status"));
    const statusText = sendTextMessage.mock.calls.map((c: any) => c[1] as string).join("\n");
    expect(statusText).toContain("• 完成提醒内容: ⚪ 全文");
  });

  it("off: /status says 摘要, and the row is absent while the gate is off", async () => {
    const bridge = makeBridgeWithConfig(false, true);
    sendTextMessage.mockClear();
    await bridge.handleMessage(wechatText("/status"));
    const withGate = sendTextMessage.mock.calls.map((c: any) => c[1] as string).join("\n");
    expect(withGate).toContain("• 完成提醒内容: ⚪ 摘要");

    // Gate off: the detail row is meaningless, so it is omitted rather than
    // advertising a setting that currently changes nothing.
    sendTextMessage.mockClear();
    const silentBridge = makeBridgeWithConfig(false, false);
    await silentBridge.handleMessage(wechatText("/status"));
    const withGateOff = sendTextMessage.mock.calls.map((c: any) => c[1] as string).join("\n");
    expect(withGateOff).not.toContain("完成提醒内容");
  });

  it("round-trips through the config store the settings page posts to", async () => {
    const { ConfigStore } = await import("../src/config-store.js");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-wx-full-"));
    try {
      const store = new ConfigStore(dir);
      expect(store.update({ notifyTaskFullReply: true }).notifyTaskFullReply).toBe(true);
      expect(new ConfigStore(dir).stored().notifyTaskFullReply).toBe(true);
      // Junk is refused rather than persisted as a truthy string.
      expect(store.update({ notifyTaskFullReply: "yes" as never }).notifyTaskFullReply).toBe(true);
      expect(new ConfigStore(dir).resolve(defaultConfig()).notifyTaskFullReply).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("WeChat-answer receipts are not gated by the cross-session switches", () => {
  /**
   * The cross-session switches gate *unsolicited* notices. A receipt for an
   * answer the user just typed is a direct acknowledgement (same class as the
   * `/rq` receipt), so it must arrive with both gates off — otherwise the
   * user's own action looks swallowed.
   */
  function receiptTexts(): string[] {
    return sendTextMessage.mock.calls.map((c: any) => c[1] as string);
  }

  it("both gates off: answering a current-session approval still confirms it", async () => {
    const bridge = makeBridgeWithConfig(false, false);
    // sess-A is u1's current session, so this card is answerable bare.
    bridge.handleMuxFrame(approvalFrame("a-cur", "ap-cur", "sess-A"));
    await flushTicks();
    sendTextMessage.mockClear();

    await bridge.handleMessage(wechatText("1"));
    await (bridge as any).outboundSerial;

    expect(receiptTexts().some((t: string) => t.includes("已允许（pwsh）。"))).toBe(true);
    expect(receiptTexts().some((t: string) => t.includes("权限卡 P1"))).toBe(false);
  });

  it("both gates off: answering a current-session question still confirms it", async () => {
    const bridge = makeBridgeWithConfig(false, false);
    bridge.handleMuxFrame(questionFrame("q-cur", "sess-A"));
    await flushTicks();
    sendTextMessage.mockClear();

    await bridge.handleMessage(wechatText("2"));
    await (bridge as any).outboundSerial;

    expect(receiptTexts().some((t: string) => t.includes("已回复提问卡。"))).toBe(true);
    expect(receiptTexts().some((t: string) => t.includes("提问卡 P1"))).toBe(false);
  });

  it("a current-session card carries no cross-session warning marker", async () => {
    const bridge = makeBridgeWithConfig(true, false);
    bridge.handleMuxFrame(questionFrame("q-cur", "sess-A"));
    await flushTicks();
    await new Promise((r) => setTimeout(r, 10));

    const card = receiptTexts().find((t: string) => t.includes("Continue?"));
    expect(card).toBeDefined();
    expect(card).not.toContain("来自其他会话");
    expect(card).not.toContain("❗");
  });
});
