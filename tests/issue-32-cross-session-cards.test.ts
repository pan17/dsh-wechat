/**
 * Issue #32 — cross-session card prompts must match what replies actually do.
 *
 * Contract:
 *   - Cross-session cards are answered ONLY via `P{n}=…` and closed via `P{n}=/rq`.
 *     Bare `1`/`2`/`once`/`reject`, free text and `/rq` only affect the current session.
 *   - Therefore a cross-session card's body must NOT print bare-reply instructions
 *     (`回复：1 或 2`, `直接回复你的答案`, `回复选项编号（如 1）`, bare `1 --- 2`).
 *   - Every example printed on a cross-session card must work verbatim when sent.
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
import { ConfigStore } from "../src/config-store.js";
import { MessageType } from "../src/weixin/types.js";
import { formatApprovalCard, type PendingApprovalCard } from "../src/adapter/approval-format.js";
import { formatQuestionForWeChat } from "../src/adapter/question-format.js";
import type { AskUserQuestionItem } from "../src/dsh/types.js";

function makeBridge(cards = true, bare = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-wx-issue32-"));
  const ctx: any = {
    get: (name: string) => {
      if (name === "workspaceRegistry") {
        return {
          list: () => [{ path: "C:\\work", title: "work", sessionIds: ["sess-B"], createdAt: "", id: "ws1" }],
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
  cfg.crossSessionBareReply = bare;
  const bridge = new WeChatDSHBridge(ctx, cfg, undefined, new ConfigStore(dir));
  const state: any = (bridge as any).state;
  state.ensureUser("u1", "C:\\work");
  state.update("u1", { sessionId: "sess-A" });
  state.watchSession("u1", "sess-B");
  (bridge as any).token = { baseUrl: "https://x", token: "t" };
  (bridge as any).ops.readSessionTitle = async (id: string) => (id === "sess-B" ? "后台任务" : "当前会话");
  return bridge as any;
}

function flushTicks(): Promise<void> {
  return new Promise<void>((r) => setTimeout(r, 15));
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

function questionFrame(rpcId: string, sessionId = "sess-B", questions?: AskUserQuestionItem[]) {
  return {
    type: "server-request",
    rpcId,
    method: "question/requested",
    payload: {
      type: "question/requested",
      sessionId,
      questions: questions ?? [{ id: "q1", question: "Continue?", options: [{ label: "Yes" }, { label: "No" }] }],
    },
  };
}

function sentTexts(): string[] {
  return sendTextMessage.mock.calls.map((c: any) => c[1] as string);
}

beforeEach(() => {
  vi.clearAllMocks();
  sendTextMessage.mockResolvedValue(undefined);
  sendMediaMessage.mockResolvedValue(undefined);
});

describe("formatters: cross-session cards only print P{n}= hints", () => {
  const entry: PendingApprovalCard = {
    rpcId: "r1",
    sessionId: "sess-B",
    approvalId: "a1",
    toolName: "bash",
    askedAt: 1,
  };

  it("approval card (single, cross-session) never prints bare 1/2 or /rq", () => {
    const text = formatApprovalCard(entry, 1, 1, { crossSession: true });
    expect(text).toContain("回复 P1=1 允许 / P1=2 拒绝；关闭 P1=/rq");
    expect(text).not.toContain("回复：1 或 2");
    expect(text).not.toContain("关闭：/rq");
  });

  it("approval card (multiple, cross-session) uses its global P index, not bare 1/2", () => {
    const text = formatApprovalCard(entry, 2, 3, { crossSession: true });
    expect(text).toContain("P2=1 允许 / P2=2 拒绝");
    expect(text).toContain("直接回 1 或 2、/rq 只对当前会话生效");
    expect(text).not.toContain("回复：1 或 2");
  });

  it("current-session approval card keeps its bare reply prompt", () => {
    expect(formatApprovalCard(entry, 1, 1, { crossSession: false })).toContain("回复：1 或 2；关闭：/rq");
    expect(formatApprovalCard(entry, 1, 2)).toContain("P1=1 P2=2");
  });

  it("a very long reason never truncates away the reply instructions", () => {
    const text = formatApprovalCard(
      { ...entry, reason: "详细原因".repeat(1500) },
      1,
      1,
      { crossSession: true },
    );
    expect(text.length).toBeLessThanOrEqual(1800);
    expect(text).toContain("回复 P1=1 允许 / P1=2 拒绝；关闭 P1=/rq");
  });

  it("single cross-session question (options and free-text) uses P{n}= hints", () => {
    const withOptions = formatQuestionForWeChat(
      [{ id: "q1", question: "Pick", options: [{ label: "A" }] }],
      { crossSessionIndex: 1 },
    );
    expect(withOptions).toContain("P1=1");
    expect(withOptions).toContain("P1=/rq");
    expect(withOptions).not.toContain("回复选项编号（如 1）");
    expect(withOptions).not.toContain("多选");

    const multiSelect = formatQuestionForWeChat(
      [
        {
          id: "q1",
          question: "Pick many",
          multiSelect: true,
          options: [{ label: "A" }, { label: "B" }, { label: "C" }],
        },
      ],
      { crossSessionIndex: 1 },
    );
    expect(multiSelect).toContain("多选用 P1=1, 3");

    const freeText = formatQuestionForWeChat([{ id: "q1", question: "Why?" }], { crossSessionIndex: 3 });
    expect(freeText).toContain("P3=你的答案");
    expect(freeText).toContain("P3=/rq");
    expect(freeText).not.toContain("直接回复你的答案");
  });

  it("multi-question cross-session hints prefix every example and shorthand with P{n}=", () => {
    const items: AskUserQuestionItem[] = [
      { id: "q1", question: "Q1", options: [{ label: "A1" }, { label: "B1" }, { label: "C1" }] },
      { id: "q2", question: "Q2", options: [{ label: "A2" }, { label: "B2" }, { label: "C2" }] },
      { id: "q3", question: "Q3", options: [{ label: "A3" }, { label: "B3" }, { label: "C3" }] },
    ];
    const text = formatQuestionForWeChat(items, { crossSessionIndex: 2 });
    expect(text).toContain("P2=Q1=1 Q2=2");
    expect(text).toContain("P2=Q1-我的想法 Q2-补充说明");
    expect(text).toContain("P2=1 --- 2 --- 3");
    expect(text).not.toContain("（按顺序）：1 ---");
    expect(text).not.toContain("简写（按顺序）：1 ---");
    expect(text).toContain("P2=/rq");
  });
});

describe("bridge: pushed cross-session card text matches routing", () => {
  it("lone cross-session approval card: one P1 hint with no duplicate footer, bare 1/2 and /rq do NOT touch it, P1= works", async () => {
    const bridge = makeBridge(true);
    bridge.handleMuxFrame(approvalFrame("a-bg", "ap-bg", "sess-B"));
    await flushTicks();
    const cardText = sentTexts().find((t) => t.includes("bash"))!;
    expect(cardText).toBeDefined();
    expect(cardText).toContain("❗来自其他会话 — 回复 P1=1 允许 / P1=2 拒绝；关闭 P1=/rq");
    expect(cardText.match(/回复 P1=1 允许/g)).toHaveLength(1);
    expect(cardText).not.toContain("与 DSH 界面同款卡片");
    expect(cardText).not.toContain("回复：1 或 2");
    expect(cardText).not.toContain("关闭：/rq");

    const outcomes: string[] = [];
    bridge.pendingApprovals.get("u1")[0].settleWechat = (o: string) => outcomes.push(o);
    const enqueueSpy = vi.spyOn(bridge, "enqueueInbound").mockResolvedValue(undefined);

    for (const bare of ["1", "2", "once", "reject"]) {
      await bridge.handleMessage(wechatText(bare));
    }
    expect(outcomes).toEqual([]);
    expect(enqueueSpy).toHaveBeenCalledTimes(4);
    expect(bridge.pendingApprovals.get("u1")).toHaveLength(1);

    sendTextMessage.mockClear();
    await bridge.handleMessage(wechatText("/rq"));
    expect(outcomes).toEqual([]);
    expect(bridge.pendingApprovals.get("u1")).toHaveLength(1);
    expect(sentTexts().some((t) => t.includes("当前会话没有待处理卡片"))).toBe(true);

    await bridge.handleMessage(wechatText("P1=1"));
    expect(outcomes).toEqual(["allowed-once"]);
    expect(bridge.pendingApprovals.get("u1") ?? []).toHaveLength(0);
    expect(sentTexts().some((t) => t.includes("已允许权限卡 P1（bash）"))).toBe(true);
  });

  it("global P index shared with a question card: approval printed as P2 is settled by P2=1", async () => {
    const bridge = makeBridge(true);
    bridge.handleMuxFrame(questionFrame("q-bg", "sess-B"));
    bridge.handleMuxFrame(approvalFrame("a-bg", "ap-bg", "sess-B"));
    await flushTicks();
    const cardText = sentTexts().find((t) => t.includes("bash"))!;
    expect(cardText).toContain("P2=1 允许 / P2=2 拒绝");
    expect(cardText).not.toContain("P1=1");

    const outcomes: string[] = [];
    const ap = bridge.pendingApprovals.get("u1")[0];
    ap.settleWechat = (o: string) => outcomes.push(o);
    await bridge.handleMessage(wechatText("P2=1"));
    expect(outcomes).toEqual(["allowed-once"]);
    expect(sentTexts().some((t) => t.includes("已允许权限卡 P2（bash）"))).toBe(true);
    // The question card at P1 is untouched.
    expect(bridge.pendingQuestions.get("u1")).toHaveLength(1);
  });

  it("cross-session question card: no bare prompt in body, bare text goes to current session, P1= answers", async () => {
    const bridge = makeBridge(true);
    bridge.handleMuxFrame(questionFrame("q-bg", "sess-B"));
    await flushTicks();
    const cardText = sentTexts().find((t) => t.includes("Continue?"))!;
    expect(cardText).toBeDefined();
    expect(cardText).toContain("P1=1");
    expect(cardText).toContain("P1=/rq");
    expect(cardText).not.toContain("回复选项编号（如 1）");
    expect(cardText).not.toContain("指定本卡，例如");

    const answers: unknown[] = [];
    bridge.pendingQuestions.get("u1")[0].settleWechat = (a: unknown) => answers.push(a);
    const enqueueSpy = vi.spyOn(bridge, "enqueueInbound").mockResolvedValue(undefined);

    await bridge.handleMessage(wechatText("1"));
    await bridge.handleMessage(wechatText("继续"));
    expect(answers).toEqual([]);
    expect(enqueueSpy).toHaveBeenCalledTimes(2);
    expect(bridge.pendingQuestions.get("u1")).toHaveLength(1);

    await bridge.handleMessage(wechatText("P1=2"));
    expect(answers).toHaveLength(1);
    expect((answers[0] as any).answers[0].selected).toEqual(["No"]);
  });

  it("every copy-pasteable syntax printed on cross-session question cards actually parses and settles", async () => {
    const multiItems: AskUserQuestionItem[] = [
      { id: "q1", question: "第一题", options: [{ label: "A1" }, { label: "B1" }, { label: "C1" }] },
      { id: "q2", question: "第二题", options: [{ label: "A2" }, { label: "B2" }, { label: "C2" }] },
      { id: "q3", question: "第三题", options: [{ label: "A3" }, { label: "B3" }, { label: "C3" }] },
    ];

    // 1) Shorthand `P1=1 --- 2 --- 3` printed in buildMultiHint.
    const b1 = makeBridge(true);
    b1.handleMuxFrame(questionFrame("q1", "sess-B", multiItems));
    await flushTicks();
    const card1 = sentTexts().find((t) => t.includes("第一题"))!;
    const shorthand = card1.split("\n").find((l) => l.includes("简写"))!.split("：")[1]!.trim();
    let answers: any = null;
    b1.pendingQuestions.get("u1")[0].settleWechat = (a: unknown) => {
      answers = a;
    };
    await b1.handleMessage(wechatText(shorthand));
    expect(answers).not.toBeNull();
    expect(answers.answers.map((a: any) => a.selected)).toEqual([["A1"], ["B2"], ["C3"]]);
    expect(b1.pendingQuestions.get("u1") ?? []).toHaveLength(0);

    // 2) Custom-text example `P1=Q1-我的想法 Q2-补充说明` printed in buildMultiHint.
    const b2 = makeBridge(true);
    b2.handleMuxFrame(questionFrame("q2", "sess-B", multiItems));
    await flushTicks();
    const card2 = sentTexts().find((t) => t.includes("第一题"))!;
    const customLine = card2.split("\n").find((l) => l.includes("自定义文字："))!.split("：")[1]!.trim();
    b2.pendingQuestions.get("u1")[0].settleWechat = (a: unknown) => {
      answers = a;
    };
    await b2.handleMessage(wechatText(customLine));
    expect(answers.answers[0].custom).toBe("我的想法");
    expect(answers.answers[1].custom).toBe("补充说明");

    // 2b) Option example on a card whose 2nd question has only ONE option stays in range.
    const b2b = makeBridge(true);
    b2b.handleMuxFrame(
      questionFrame("q2b", "sess-B", [
        { id: "q1", question: "第一题：是否继续", options: [{ label: "继续" }, { label: "停止" }] },
        { id: "q2", question: "第二题：仅确认收到", options: [{ label: "收到" }] },
      ]),
    );
    await flushTicks();
    const card2b = sentTexts().find((t) => t.includes("第一题：是否继续"))!;
    expect(card2b).toContain("P1=Q1=1 Q2=1");
    expect(card2b).not.toContain("简写");
    b2b.pendingQuestions.get("u1")[0].settleWechat = (a: unknown) => {
      answers = a;
    };
    await b2b.handleMessage(wechatText("P1=Q1=1 Q2=1"));
    expect(answers.answers.map((a: any) => a.selected)).toEqual([["继续"], ["收到"]]);

    // 3) Multi-select `P1=1, 3` printed in single-question buildHint.
    const b3 = makeBridge(true);
    b3.handleMuxFrame(
      questionFrame("q3", "sess-B", [
        { id: "q1", question: "多选", multiSelect: true, options: [{ label: "甲" }, { label: "乙" }, { label: "丙" }] },
      ]),
    );
    await flushTicks();
    const card3 = sentTexts().find((t) => t.includes("多选"))!;
    expect(card3).toContain("P1=1, 3");
    let multiAnswer: any = null;
    b3.pendingQuestions.get("u1")[0].settleWechat = (a: unknown) => {
      multiAnswer = a;
    };
    await b3.handleMessage(wechatText("P1=1, 3"));
    expect(multiAnswer.answers[0].selected).toEqual(["甲", "丙"]);

    // 4) Close example `P1=/rq` closes the cross-session question card.
    const b4 = makeBridge(true);
    b4.handleMuxFrame(questionFrame("q4", "sess-B"));
    await flushTicks();
    const cancelled: unknown[] = [];
    b4.pendingQuestions.get("u1")[0].cancelWechat = (e: unknown) => cancelled.push(e);
    await b4.handleMessage(wechatText("P1=/rq"));
    expect(cancelled).toHaveLength(1);
    expect(b4.pendingQuestions.get("u1") ?? []).toHaveLength(0);
  });
});

describe("lone cross-session card bare replies (crossSessionBareReply on)", () => {
  it("defaults off and persists as a boolean config key", () => {
    expect(defaultConfig().crossSessionBareReply).toBe(false);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-wx-bare-config-"));
    const store = new ConfigStore(dir);
    expect(store.resolve(defaultConfig()).crossSessionBareReply).toBe(false);
    expect(store.update({ crossSessionBareReply: true }).crossSessionBareReply).toBe(true);
    expect(new ConfigStore(dir).stored().crossSessionBareReply).toBe(true);
    expect(store.update({ crossSessionBareReply: "yes" as never }).crossSessionBareReply).toBe(true);
  });

  it("lone cross-session approval accepts bare 1/2/once/reject; other text still reaches the current session", async () => {
    for (const [input, expected] of [
      ["1", "allowed-once"],
      ["2", "rejected"],
      ["once", "allowed-once"],
      ["reject", "rejected"],
    ] as const) {
      sendTextMessage.mockClear();
      const bridge = makeBridge(true, true);
      bridge.handleMuxFrame(approvalFrame("a-bg", "ap-bg", "sess-B"));
      await flushTicks();
      const cardText = sentTexts().find((t) => t.includes("bash"))!;
      expect(cardText).toContain("回复：1 或 2；关闭：/rq");
      expect(cardText).toContain("当前仅此一张待处理卡片");
      expect(cardText).not.toContain("P1=1");
      const outcomes: string[] = [];
      bridge.pendingApprovals.get("u1")[0].settleWechat = (o: string) => outcomes.push(o);
      await bridge.handleMessage(wechatText(input));
      expect(outcomes).toEqual([expected]);
      expect(bridge.pendingApprovals.get("u1") ?? []).toHaveLength(0);
      const label = expected === "allowed-once" ? "已允许" : "已拒绝";
      expect(sentTexts().some((t) => t.includes(`${label}（bash）。`))).toBe(true);
      expect(sentTexts().some((t) => t.includes("权限卡 P1（bash）"))).toBe(false);
    }

    sendTextMessage.mockClear();
    const bridge = makeBridge(true, true);
    bridge.handleMuxFrame(approvalFrame("a-bg", "ap-bg", "sess-B"));
    await flushTicks();
    const outcomes: string[] = [];
    bridge.pendingApprovals.get("u1")[0].settleWechat = (o: string) => outcomes.push(o);
    const enqueueSpy = vi.spyOn(bridge, "enqueueInbound").mockResolvedValue(undefined);
    for (const text of ["hello", "1 | 2", "once upon a time"]) {
      await bridge.handleMessage(wechatText(text));
    }
    expect(outcomes).toEqual([]);
    expect(enqueueSpy).toHaveBeenCalledTimes(3);
    expect(bridge.pendingApprovals.get("u1")).toHaveLength(1);
  });

  it("lone cross-session approval is closed by /rq when the switch is on", async () => {
    const bridge = makeBridge(true, true);
    bridge.handleMuxFrame(approvalFrame("a-bg", "ap-bg", "sess-B"));
    await flushTicks();
    const outcomes: string[] = [];
    bridge.pendingApprovals.get("u1")[0].settleWechat = (o: string) => outcomes.push(o);
    await bridge.handleMessage(wechatText("/rq"));
    expect(outcomes).toEqual(["rejected"]);
    expect(bridge.pendingApprovals.get("u1") ?? []).toHaveLength(0);
    expect(sentTexts().some((t) => t.includes("已关闭权限卡（bash）。"))).toBe(true);
    expect(sentTexts().some((t) => t.includes("已关闭权限卡 P1"))).toBe(false);
  });

  it("a current-session card revokes the lone cross card, reminds the user, and bare 1 only settles the current card", async () => {
    const bridge = makeBridge(true, true);
    bridge.handleMuxFrame(approvalFrame("a-bg", "ap-bg", "sess-B"));
    await flushTicks();
    expect(sentTexts().find((t) => t.includes("bash"))).toContain("回复：1 或 2；关闭：/rq");
    sendTextMessage.mockClear();

    bridge.handleMuxFrame(approvalFrame("a-cur", "ap-cur", "sess-A"));
    await flushTicks();
    const texts = sentTexts();
    expect(texts.some((t) => t.includes("之前的跨会话权限卡（bash）现在请改用 P1=1 / P1=2"))).toBe(true);
    expect(texts.some((t) => t.includes("直接回 1 或 2 — 只作用于当前会话的权限卡"))).toBe(true);

    const outcomes: Record<string, string> = {};
    for (const card of bridge.pendingApprovals.get("u1")) {
      card.settleWechat = (o: string) => {
        outcomes[card.rpcId] = o;
      };
    }
    await bridge.handleMessage(wechatText("1"));
    expect(outcomes["a-cur"]).toBe("allowed-once");
    expect(outcomes["a-bg"]).toBeUndefined();
    expect(bridge.pendingApprovals.get("u1")?.map((c: any) => c.rpcId)).toEqual(["a-bg"]);

    await bridge.handleMessage(wechatText("P1=1"));
    expect(outcomes["a-bg"]).toBe("allowed-once");
    expect(bridge.pendingApprovals.get("u1") ?? []).toHaveLength(0);
  });

  it("a current-session question makes the cross approval P2; bare 1 answers the question and the approval can bare again once alone", async () => {
    const bridge = makeBridge(true, true);
    bridge.handleMuxFrame(approvalFrame("a-bg", "ap-bg", "sess-B"));
    await flushTicks();
    sendTextMessage.mockClear();

    bridge.handleMuxFrame(questionFrame("q-cur", "sess-A"));
    await flushTicks();
    expect(sentTexts().some((t) => t.includes("之前的跨会话权限卡（bash）现在请改用 P2=1 / P2=2"))).toBe(true);
    const questionText = sentTexts().find((t) => t.includes("Continue?"))!;
    expect(questionText).not.toContain("此卡编号 P1");

    const answers: unknown[] = [];
    bridge.pendingQuestions.get("u1")[0].settleWechat = (a: unknown) => answers.push(a);
    const outcomes: string[] = [];
    bridge.pendingApprovals.get("u1")[0].settleWechat = (o: string) => outcomes.push(o);
    await bridge.handleMessage(wechatText("1"));
    expect(answers).toHaveLength(1);
    expect(outcomes).toEqual([]);
    expect(bridge.pendingApprovals.get("u1")).toHaveLength(1);

    // The question is gone; the approval is the only card again and its original bare prompt applies.
    await bridge.handleMessage(wechatText("1"));
    expect(outcomes).toEqual(["allowed-once"]);
    expect(bridge.pendingApprovals.get("u1") ?? []).toHaveLength(0);
  });

  it("lone cross-session question accepts a bare answer and /rq when the switch is on", async () => {
    const bridge = makeBridge(true, true);
    bridge.handleMuxFrame(questionFrame("q-bg", "sess-B"));
    await flushTicks();
    const cardText = sentTexts().find((t) => t.includes("Continue?"))!;
    expect(cardText).toContain("本卡来自其他会话，当前仅此一张待处理卡片");
    expect(cardText).toContain("回复选项编号（如 1）");
    expect(cardText).not.toContain("P1=1");
    const answers: any[] = [];
    bridge.pendingQuestions.get("u1")[0].settleWechat = (a: unknown) => answers.push(a);
    await bridge.handleMessage(wechatText("2"));
    expect(answers).toHaveLength(1);
    expect(answers[0].answers[0].selected).toEqual(["No"]);
    expect(bridge.pendingQuestions.get("u1") ?? []).toHaveLength(0);
    expect(sentTexts().some((t) => t.includes("已回复提问卡。"))).toBe(true);
    expect(sentTexts().some((t) => t.includes("已回复提问卡 P1"))).toBe(false);

    const b2 = makeBridge(true, true);
    b2.handleMuxFrame(questionFrame("q-bg", "sess-B"));
    await flushTicks();
    const cancelled: unknown[] = [];
    b2.pendingQuestions.get("u1")[0].cancelWechat = (e: unknown) => cancelled.push(e);
    await b2.handleMessage(wechatText("/rq"));
    expect(cancelled).toHaveLength(1);
    expect(b2.pendingQuestions.get("u1") ?? []).toHaveLength(0);
  });

  it("a question card arriving after the settings-page toggle uses the bare prompt", async () => {
    const bridge = makeBridge(true, false);
    await bridge.updateConfig({ crossSessionBareReply: true });
    bridge.handleMuxFrame(questionFrame("q-after-toggle", "sess-B"));
    await flushTicks();
    const cardText = sentTexts().find((t) => t.includes("Continue?"))!;
    expect(cardText).toContain("本卡来自其他会话，当前仅此一张待处理卡片");
    expect(cardText).not.toContain("请回复 P1=选项编号");
  });

  it("a card uses the persisted switch even when another ConfigStore saved it after startup", async () => {
    const bridge = makeBridge(true, false);
    const otherStore = new ConfigStore(bridge.getConfig().storageDir);
    otherStore.update({ crossSessionBareReply: true });
    bridge.handleMuxFrame(questionFrame("q-after-external-save", "sess-B"));
    await flushTicks();
    const cardText = sentTexts().find((t) => t.includes("Continue?"))!;
    expect(cardText).toContain("本卡来自其他会话，当前仅此一张待处理卡片");
    expect(cardText).not.toContain("请回复 P1=选项编号");
  });

  it("two cross-session cards both use P numbers and bare 1 goes to the current session", async () => {
    const bridge = makeBridge(true, true);
    bridge.handleMuxFrame(approvalFrame("a1", "ap1", "sess-B"));
    bridge.handleMuxFrame(approvalFrame("a2", "ap2", "sess-B"));
    await flushTicks();
    const texts = sentTexts();
    expect(texts.some((t) => t.includes("P1=1 允许 / P1=2 拒绝"))).toBe(true);
    expect(texts.some((t) => t.includes("P2=1 允许 / P2=2 拒绝"))).toBe(true);
    expect(texts.some((t) => t.includes("回复：1 或 2；关闭：/rq"))).toBe(false);

    const outcomes: Record<string, string> = {};
    for (const card of bridge.pendingApprovals.get("u1")) {
      card.settleWechat = (o: string) => {
        outcomes[card.rpcId] = o;
      };
    }
    const enqueueSpy = vi.spyOn(bridge, "enqueueInbound").mockResolvedValue(undefined);
    await bridge.handleMessage(wechatText("1"));
    expect(enqueueSpy).toHaveBeenCalledTimes(1);
    expect(outcomes).toEqual({});
    await bridge.handleMessage(wechatText("P1=1"));
    expect(outcomes["a1"]).toBe("allowed-once");
  });

  it("a cross card pushed while another card existed never becomes bare later", async () => {
    const bridge = makeBridge(true, true);
    bridge.handleMuxFrame(approvalFrame("a-bg", "ap-bg", "sess-B"));
    bridge.handleMuxFrame(approvalFrame("a-cur", "ap-cur", "sess-A"));
    await flushTicks();
    const outcomes: Record<string, string> = {};
    for (const card of bridge.pendingApprovals.get("u1")) {
      card.settleWechat = (o: string) => {
        outcomes[card.rpcId] = o;
      };
    }
    bridge.handleMuxFrame({
      type: "server-request",
      rpcId: "res-cur",
      method: "approval/resolved",
      payload: { type: "approval/resolved", approvalId: "ap-cur", outcome: "allowed-once" },
    });
    await flushTicks();
    expect(bridge.pendingApprovals.get("u1")?.map((c: any) => c.rpcId)).toEqual(["a-bg"]);
    const enqueueSpy = vi.spyOn(bridge, "enqueueInbound").mockResolvedValue(undefined);
    await bridge.handleMessage(wechatText("1"));
    expect(enqueueSpy).toHaveBeenCalledTimes(1);
    expect(outcomes["a-bg"]).toBeUndefined();
    await bridge.handleMessage(wechatText("P1=1"));
    expect(outcomes["a-bg"]).toBe("allowed-once");
  });
});
