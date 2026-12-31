/**
 * Approval card formatting and reply parsing for the WeChat mirror card.
 *
 * The card mirrors the DSH GUI approval card exactly (tool name, reason,
 * allow-once / reject) because it answers the same Host `approval/request`
 * waterfall; WeChat and GUI race, whoever answers first wins. Reply grammar:
 *   `1` / `2`          → positional (once / reject) for a single card
 *   `once` / `reject`  → keyword forms (case-insensitive)
 *   `P1=1 P2=2`        → per-card decisions when several are pending
 *   `P2-reject`        → dash forces reject for that card
 */

export type ApprovalReplyValue = "once" | "reject";

export interface ApprovalDecision {
  /** The card's rpcId (respond echo). */
  rpcId: string;
  reply: ApprovalReplyValue;
}

export interface PendingApprovalCard {
  rpcId: string;
  sessionId: string;
  approvalId: string;
  toolName: string;
  reason?: string;
  askedAt: number;
}

/** Max length of a freeform rejection message. */
const MAX_MESSAGE_LEN = 500;
/** Soft cap on the full card size; headroom under WeChat's 2000-char limit. */
const MAX_CARD_LEN = 1800;

export interface ApprovalCardFormatOptions {
  /** True when this card belongs to a session other than the user's current one. */
  crossSession?: boolean;
  /**
   * True when this lone cross-session card accepts bare `1`/`2` (and `/rq`).
   * Renders the direct-reply prompt instead of `P{n}=` instructions.
   */
  bareReply?: boolean;
  /**
   * True when a current-session card coexists with cards from other sessions.
   * The direct-reply line is then the only unambiguous path for this card.
   */
  mixedSessions?: boolean;
}

/** True when the reply is an exact bare approval keyword/index (`1`, `2`, `once`, `reject`). */
export function isExactBareApprovalReply(value: string): boolean {
  const lower = value.trim().toLowerCase();
  return lower === "1" || lower === "2" || lower === "once" || lower === "reject";
}

/** Render one approval frame as a WeChat-friendly card (GUI-equivalent info). */
export function formatApprovalCard(
  entry: PendingApprovalCard,
  index?: number,
  total?: number,
  options?: ApprovalCardFormatOptions,
): string {
  const lines: string[] = [];
  const crossSession = options?.crossSession === true;
  const header =
    index !== undefined && total !== undefined && total > 1
      ? `🔒 权限 ${index}/${total}`
      : "🔒 需要权限确认";
  lines.push(header);
  lines.push("");

  lines.push(`工具: ${entry.toolName}`);
  lines.push("");

  if (entry.reason) {
    lines.push("详情:");
    // Leave room below for the reply instructions + footer so the 1800-char
    // soft cap never slices off the "how to answer" lines.
    const maxReason = MAX_CARD_LEN - 700;
    const reason =
      entry.reason.length > maxReason ? entry.reason.slice(0, maxReason - 1) + "…" : entry.reason;
    lines.push(`  ${reason}`);
    lines.push("");
  }

  lines.push("请回复其中一个：");
  lines.push("  1. once   — 仅允许这一次");
  lines.push("  2. reject — 拒绝这次调用");
  lines.push("");

  const pn = index ?? 1;
  if (crossSession) {
    if (options?.bareReply) {
      // The caller only sets this while this card is the sole answerable card
      // and the feature switch is on.
      lines.push("回复：1 或 2；关闭：/rq");
    } else if (total !== undefined && total > 1) {
      // Cross-session cards are not settled by bare replies unless explicitly
      // allowed above, so every hint here carries `P{n}=`.
      lines.push(`💡 当前有 ${total} 张待处理卡片，本卡来自其他会话，请用编号回复：`);
      lines.push(`  • P${pn}=1 允许 / P${pn}=2 拒绝；关闭 P${pn}=/rq`);
      lines.push("  • 直接回 1 或 2、/rq 只对当前会话生效");
    } else {
      lines.push(`❗来自其他会话 — 回复 P${pn}=1 允许 / P${pn}=2 拒绝；关闭 P${pn}=/rq`);
    }
  } else if (index !== undefined && total !== undefined && total > 1) {
    lines.push(`💡 当前有 ${total} 张权限卡待处理。可发送：`);
    if (options?.mixedSessions) {
      lines.push(`  • 直接回 1 或 2 — 只作用于当前会话的权限卡`);
    }
    lines.push(`  • P${index}=1 P${nextIndex(index)}=2 …  — 分别指定（跨会话必须用此格式）`);
    lines.push(`  • 1 | 2        — 仅当全部卡来自同一会话时对全部生效`);
  } else {
    lines.push("回复：1 或 2；关闭：/rq");
  }
  let card = lines.join("\n");
  if (card.length > MAX_CARD_LEN) {
    card = card.slice(0, MAX_CARD_LEN - 1) + "…";
  }
  return card;
}

/** 1-based next index for the Pn=… grammar hint, wrapping at 9. */
function nextIndex(i: number): number {
  return i >= 9 ? 1 : i + 1;
}

/**
 * Parse the user's reply into per-card decisions.
 */
export function parseApprovalReply(
  input: string,
  pending: ReadonlyArray<PendingApprovalCard>,
): { decisions: ApprovalDecision[]; warnings: string[] } {
  const trimmed = input.trim();
  if (!trimmed) {
    return { decisions: [], warnings: ["回复为空"] };
  }
  if (pending.length === 0) {
    return { decisions: [], warnings: ["没有待处理的权限卡"] };
  }

  const decisions: ApprovalDecision[] = [];
  const warnings: string[] = [];

  // Step 1: per-card P{n}= / P{n}- segments.
  const PN_SEGMENT_RE = /P(\d+)\s*([=\-])\s*([\s\S]*?)(?=P\d+\s*[=\-]|$)/gi;
  let pnMatch: RegExpExecArray | null;
  const matchedIndices = new Set<number>();

  while ((pnMatch = PN_SEGMENT_RE.exec(trimmed)) !== null) {
    const n = parseInt(pnMatch[1]!, 10);
    const marker = pnMatch[2] as "=" | "-";
    const rest = (pnMatch[3] ?? "").trim();

    if (n < 1 || n > pending.length) {
      warnings.push(`P${n} 超出范围（共 ${pending.length} 张卡）`);
      continue;
    }
    const idx = n - 1;
    const target = pending[idx]!;
    matchedIndices.add(idx);

    if (marker === "-") {
      // Dash forces reject (message allowed as trailing text).
      if (!rest) {
        warnings.push(`P${n} 短横线后没有内容，已跳过`);
        continue;
      }
      upsertDecision(decisions, { rpcId: target.rpcId, reply: "reject" });
      continue;
    }

    // "=" marker: parse the value.
    if (rest === "") {
      warnings.push(`P${n} 内容为空，已跳过`);
      continue;
    }
    if (/[,;、]/.test(rest)) {
      warnings.push(`P${n} 不支持多选；请回单个 1/2，或 P1=once|reject`);
      continue;
    }
    const parsed = parseValue(rest);
    if (!parsed) {
      warnings.push(`P${n} 无法识别「${truncate(rest, 40)}」`);
      continue;
    }
    upsertDecision(decisions, { rpcId: target.rpcId, reply: parsed });
  }

  // Step 2: fall back to positional/keyword against all pending cards.
  if (decisions.length === 0 && matchedIndices.size === 0) {
    if (/[,;、]/.test(trimmed)) {
      warnings.push("不支持多选；请回单个 1/2，或 P1=once|reject");
    } else {
      const positional = parseValue(trimmed);
      if (positional) {
        if (pending.length > 1) {
          warnings.push(`该回复将对全部 ${pending.length} 张待处理权限卡生效`);
        }
        for (const target of pending) {
          upsertDecision(decisions, { rpcId: target.rpcId, reply: positional });
        }
      } else {
        warnings.push(`无法识别「${truncate(trimmed, 50)}」；请回 1|2 或 once|reject`);
      }
    }
  }

  return { decisions, warnings };
}

function upsertDecision(decisions: ApprovalDecision[], decision: ApprovalDecision): void {
  const existing = decisions.findIndex((d) => d.rpcId === decision.rpcId);
  if (existing >= 0) {
    decisions[existing] = decision;
  } else {
    decisions.push(decision);
  }
}

/** `1`/`once` → once; `2`/`reject` → reject. */
function parseValue(value: string): ApprovalReplyValue | null {
  const lower = value.trim().toLowerCase();
  if (lower === "1" || lower === "once" || lower.startsWith("once ")) return "once";
  if (lower === "2" || lower === "reject" || lower.startsWith("reject ")) return "reject";
  return null;
}

function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return s.slice(0, max);
}

/** Keep MAX_MESSAGE_LEN exported for parity with the reference grammar. */
export { MAX_MESSAGE_LEN };
