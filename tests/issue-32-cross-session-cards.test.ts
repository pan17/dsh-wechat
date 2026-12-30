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
import { formatApprovalCard } from "../src/adapter/approval-format.js";
import { formatQuestionForWeChat } from "../src/adapter/question-format.js";

function makeBridge() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-wx-issue32-"));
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
  cfg.crossSessionNotify = true;
  cfg.notifyTaskEvents = false;
  const bridge = new WeChatDSHBridge(ctx, cfg);
  const state: any = (bridge as any).state;
  state.ensureUser("u1", "C:\\work");
  state.update("u1", { sessionId: "sess-A" });
  state.watchSession("u1", "sess-B");
  (bridge as any).token = { baseUrl: "https://x", token: "t" };
  (bridge as any).ops.readSessionTitle = async (id: string) =>
    id === "sess-B" ? "后台任务" : "当前会话";
  return bridge as any;
}

function flushTicks(): Promise<void> {
  return new Promise<void>((r) => setImmediate(r));
}

function wechatText(text: string) {
  return {
    message_type: MessageType.USER,
    from_user_id: "u1",
    context_token: "tok",
    item_list: [{ type: 1, text_item: { text } }],
  };
}

function approvalFrame(rpcId: string, approvalId: string, sessionId = "sess-B") {
  return {
    type: "server-request",
    rpcId,
    method: "approval/requested",
    payload: { type: "approval/requested", sessionId, approvalId, toolName: "bash" },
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
});

describe("issue #32: cross-session card formatting and single-card bare reply", () => {
  it("formatApprovalCard uses P{n}= hints when crossSession is true", () => {
    const text = formatApprovalCard(
      { rpcId: "r1", sessionId: "sess-B", approvalId: "ap-1", toolName: "bash", askedAt: 1 },
      1,
      1,
      { crossSession: true },
    );
    expect(text).not.toContain("回复：1 或 2；关闭：/rq");
    expect(text).toContain("P1=1");
    expect(text).toContain("P1=2");
    expect(text).toContain("P1=/rq");
  });

  it("formatQuestionForWeChat uses P{n}= hints when crossSessionIndex is provided", () => {
    const singleWithOpts = formatQuestionForWeChat(
      [{ id: "q1", question: "Pick one", options: [{ label: "A" }] }],
      { crossSessionIndex: 1 },
    );
    expect(singleWithOpts).not.toContain("回复选项编号（如 1）");
    expect(singleWithOpts).not.toContain("发送 `/rq` 关闭当前会话此卡");
    expect(singleWithOpts).toContain("P1=1");
    expect(singleWithOpts).toContain("P1=/rq");

    const singleFree = formatQuestionForWeChat(
      [{ id: "q1", question: "Why?" }],
      { crossSessionIndex: 2 },
    );
    expect(singleFree).not.toContain("直接回复你的答案");
    expect(singleFree).toContain("P2=");
    expect(singleFree).toContain("P2=/rq");
  });

  it("cross-session approval card pushed via bridge does not contain contradictory bare prompt", async () => {
    const bridge = makeBridge();
    bridge.handleMuxFrame(approvalFrame("a-bg", "ap-1", "sess-B"));
    await flushTicks();
    await new Promise((r) => setTimeout(r, 10));
    const texts = sendTextMessage.mock.calls.map((c: any) => c[1] as string);
    const card = texts.find((t: string) => t.includes("bash"));
    expect(card).toBeDefined();
    expect(card).not.toContain("回复：1 或 2；关闭：/rq");
    expect(card).toContain("❗来自其他会话");
    expect(card).toContain("P1=1");
  });

  it("cross-session question card pushed via bridge uses P1= prompt in body", async () => {
    const bridge = makeBridge();
    bridge.handleMuxFrame(questionFrame("q-bg", "sess-B"));
    await flushTicks();
    await new Promise((r) => setTimeout(r, 10));
    const texts = sendTextMessage.mock.calls.map((c: any) => c[1] as string);
    const card = texts.find((t: string) => t.includes("Continue?"));
    expect(card).toBeDefined();
    expect(card).not.toContain("回复选项编号（如 1）");
    expect(card).toContain("P1=1");
  });

  it("lone cross-session approval card can be settled directly with bare 1 / 2 / once / reject", async () => {
    for (const [reply, expected] of [
      ["1", "allowed-once"],
      ["2", "rejected"],
      ["once", "allowed-once"],
      ["reject", "rejected"],
    ] as const) {
      const bridge = makeBridge();
      bridge.handleMuxFrame(approvalFrame("a-bg", "ap-1", "sess-B"));
      const card = bridge.pendingApprovals.get("u1")![0]!;
      const outcomes: string[] = [];
      card.settleWechat = (o: string) => outcomes.push(o);
      await bridge.handleMessage(wechatText(reply));
      expect(outcomes, `reply "${reply}"`).toEqual([expected]);
      expect(bridge.pendingApprovals.get("u1") ?? []).toHaveLength(0);
    }
  });

  it("lone cross-session approval card can be closed with /rq", async () => {
    const bridge = makeBridge();
    bridge.handleMuxFrame(approvalFrame("a-bg", "ap-1", "sess-B"));
    const card = bridge.pendingApprovals.get("u1")![0]!;
    const outcomes: string[] = [];
    card.settleWechat = (o: string) => outcomes.push(o);
    await bridge.handleMessage(wechatText("/rq"));
    expect(outcomes).toEqual(["rejected"]);
    expect(bridge.pendingApprovals.get("u1") ?? []).toHaveLength(0);
  });

  it("lone cross-session approval card does not swallow ordinary chat text", async () => {
    const bridge = makeBridge();
    bridge.handleMuxFrame(approvalFrame("a-bg", "ap-1", "sess-B"));
    const card = bridge.pendingApprovals.get("u1")![0]!;
    const outcomes: string[] = [];
    card.settleWechat = (o: string) => outcomes.push(o);
    const enqueueSpy = vi.spyOn(bridge, "enqueueInbound").mockResolvedValue(undefined);
    await bridge.handleMessage(wechatText("好的继续"));
    expect(outcomes).toEqual([]);
    expect(bridge.pendingApprovals.get("u1")?.length).toBe(1);
    expect(enqueueSpy).toHaveBeenCalledTimes(1);
  });

  it("multiple cross-session approval cards still require P{n}= and ignore bare 1", async () => {
    const bridge = makeBridge();
    bridge.handleMuxFrame(approvalFrame("a-bg-1", "ap-1", "sess-B"));
    bridge.handleMuxFrame(approvalFrame("a-bg-2", "ap-2", "sess-B"));
    const cards = bridge.pendingApprovals.get("u1")!;
    const outcomes: string[] = [];
    for (const c of cards) c.settleWechat = (o: string) => outcomes.push(o);
    await bridge.handleMessage(wechatText("1"));
    expect(outcomes).toEqual([]);
    expect(bridge.pendingApprovals.get("u1")?.length).toBe(2);
  });
});
