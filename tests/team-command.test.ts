/**
 * `/team` — 智能体团队协作（Agent Teams）switch from WeChat.
 *
 * Pins the contract DSH documented when it retired native `/team on|off` in
 * 0.2.1-rc.3 (`docs/upgrade-guide/v0.2.1-rc.3/team-mode-menu`):
 * plugins call `ctx.agentTeams.setEnabled(rootAgent, enabled)` with the exact
 * live ROOT Agent, and read `ctx.agentTeams.isEnabled(caller)`.
 *
 * Covers parser grammar, local-command ownership (over native `/team` and over
 * pending cards), the `DshOps` service bridge, and end-to-end `handleMessage`
 * behavior including cold resume, idempotence, and failure honesty.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  LOCAL_COMMAND_NAMES,
  commandUsageHint,
  detectUnknownSlashCommand,
  formatHelp,
  helpTopicBlock,
  isBypassSlashCommand,
  isMistypedLocalCommand,
  parseTeamCommand,
  renderProjectionSection,
} from "../src/bridge/slash.js";
import { DshOps } from "../src/dsh/ops.js";
import { defaultConfig } from "../src/config.js";
import { MessageType } from "../src/weixin/types.js";
import { helpCatalog } from "../src/help-catalog.js";

const { sendTextMessage } = vi.hoisted(() => ({ sendTextMessage: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../src/weixin/send.js", () => ({
  sendTextMessage,
  sendMediaMessage: vi.fn().mockResolvedValue(undefined),
  splitText: (text: string) => [text],
}));

import { WeChatDSHBridge } from "../src/bridge/bridge.js";

const temporaryDirs: string[] = [];
const openBridges: WeChatDSHBridge[] = [];

afterEach(() => {
  for (const bridge of openBridges.splice(0)) {
    try {
      (bridge as unknown as { audit: { close(): void } }).audit.close();
    } catch {
      // ignore
    }
  }
  for (const dir of temporaryDirs.splice(0)) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // Windows handle release is asynchronous; global temp cleanup sweeps later.
    }
  }
  vi.restoreAllMocks();
  sendTextMessage.mockClear();
});

beforeEach(() => {
  sendTextMessage.mockClear();
});

// ─── Pure parser & command-layer wiring ─────────────────────────────────────

describe("parseTeamCommand", () => {
  it("parses bare, on, off, toggle and status (case-insensitive)", () => {
    expect(parseTeamCommand("/team")).toEqual({ kind: "team", mode: "status" });
    expect(parseTeamCommand("  /TEAM  ")).toEqual({ kind: "team", mode: "status" });
    expect(parseTeamCommand("/team on")).toEqual({ kind: "team", mode: "on" });
    expect(parseTeamCommand("/TEAM OFF")).toEqual({ kind: "team", mode: "off" });
    expect(parseTeamCommand("/Team Toggle\n")).toEqual({ kind: "team", mode: "toggle" });
    expect(parseTeamCommand("/team status")).toEqual({ kind: "team", mode: "status" });
    expect(parseTeamCommand("/team   on  ")).toEqual({ kind: "team", mode: "on" });
  });

  it("rejects misspellings, glued forms and extra prose", () => {
    for (const line of [
      "",
      "team on",
      "/ team on",
      "/teamon",
      "/teams",
      "/teamx on",
      "/team enable",
      "/team yes",
      "/team on now",
      "/team off please",
      "/team 1",
    ]) {
      expect(parseTeamCommand(line), line).toBeNull();
    }
  });
});

describe("/team command-layer wiring", () => {
  it("is owned locally so a native /team never shadows it", () => {
    expect(LOCAL_COMMAND_NAMES.has("team")).toBe(true);
    for (const line of ["/team", "/team on", "/team off", "/team toggle", "/team status"]) {
      expect(isBypassSlashCommand(line), line).toBe(true);
      expect(isMistypedLocalCommand(line), line).toBe(false);
      expect(detectUnknownSlashCommand(line), line).toBeNull();
      expect(commandUsageHint(line), line).toBeNull();
    }
    // A native registration named `team` is deduplicated out of the native help block.
    const help = formatHelp([{ name: "team", description: "legacy native team", input: { hint: "<x>" } }]);
    expect(help).toContain("/team");
    expect(help).not.toContain("legacy native team");
  });

  it("answers mistyped /team with usage and bypasses cards", () => {
    for (const line of ["/team bogus", "/team on extra", "/team onn"]) {
      expect(isMistypedLocalCommand(line), line).toBe(true);
      expect(isBypassSlashCommand(line), line).toBe(true);
      expect(commandUsageHint(line), line).toContain("用法: /team");
    }
  });

  it("is catalogued once with copyable examples", () => {
    const entry = helpCatalog().commands.find((c) => c.id === "team");
    expect(entry).toBeDefined();
    expect(entry!.command).toBe("/team");
    expect(entry!.group).toBe("model");
    const block = helpTopicBlock("team")!;
    for (const ex of entry!.examples) {
      expect(block).toContain(ex.line);
      expect(block).toContain(ex.note);
    }
  });
});

// ─── /status projection renderer ────────────────────────────────────────────

describe("agentTeam in /status projections", () => {
  it("renders inside [模式] even in brief mode, with task counts", () => {
    const lines = renderProjectionSection(
      {
        agentTeam: {
          enabled: true,
          tasks: [{ status: "pending" }, { status: "completed" }, { status: "in_progress" }],
        },
        tokenUsage: { uncachedInputTokens: 10 },
      },
      { mode: "brief" },
    );
    const text = lines.join("\n");
    expect(text).toContain("[模式]");
    expect(text).toContain("• agentTeam: on · 3 个共享任务（2 未完成）");
    expect(text).not.toContain("tokenUsage");
  });

  it("renders off and tolerates missing tasks", () => {
    expect(renderProjectionSection({ agentTeam: { enabled: false } }, { mode: "brief" }).join("\n"))
      .toContain("• agentTeam: off");
    expect(renderProjectionSection({ agentTeam: null }, { mode: "brief" }).join("\n"))
      .toContain("• agentTeam: null");
  });
});

// ─── DshOps service bridge ──────────────────────────────────────────────────

describe("DshOps Agent Teams methods", () => {
  const fakeAgent = { id: "s-root" } as never;

  it("reports unsupported when the service or its methods are missing", () => {
    const ctx = { get: () => undefined, on: () => () => {} };
    const ops = new DshOps(ctx);
    expect(ops.agentTeams()).toBeUndefined();
    return expect(ops.setTeamMode(fakeAgent, true)).resolves.toEqual({ kind: "unsupported" });
  });

  it("falls back to the bound agent when rootOf is absent or throws", async () => {
    const service = { isEnabled: () => true, setEnabled: vi.fn() };
    const throwing = new DshOps({
      get: (name: string) =>
        name === "agentTeams"
          ? service
          : name === "subagents"
            ? { rootOf: () => { throw new Error("unavailable"); } }
            : undefined,
      on: () => () => {},
    });
    expect(throwing.teamRootAgent(fakeAgent)).toBe(fakeAgent);
  });

  it("maps TEAM_LEAD_REQUIRED to lead-required and errors with message", async () => {
    let failure: unknown = Object.assign(new Error("change Team mode from the root Session"), {
      code: "TEAM_LEAD_REQUIRED",
    });
    const ops = new DshOps({
      get: (name: string) =>
        name === "agentTeams"
          ? {
              isEnabled: () => false,
              setEnabled: async () => {
                throw failure;
              },
            }
          : undefined,
      on: () => () => {},
    });
    await expect(ops.setTeamMode(fakeAgent, true)).resolves.toEqual({ kind: "lead-required" });
    failure = new Error("disk full");
    await expect(ops.setTeamMode(fakeAgent, true)).resolves.toEqual({ kind: "error", message: "disk full" });
  });

  it("saves the new-root default through the advertised agent-team settings row", async () => {
    const update = vi.fn(async () => {});
    const ops = new DshOps({
      get: (name: string) => (name === "settings" ? { describe: () => [{ ns: "agent-team" }], update } : undefined),
      on: () => () => {},
    });
    await expect(ops.saveTeamDefault(true)).resolves.toBe("saved");
    expect(update).toHaveBeenCalledWith("agent-team", { defaultEnabled: true });
    await expect(ops.saveTeamDefault(false)).resolves.toBe("saved");
    expect(update).toHaveBeenLastCalledWith("agent-team", { defaultEnabled: false });
  });

  it("uses a profile-prefixed agent-team row when describe lists one", async () => {
    const update = vi.fn(async () => {});
    const ops = new DshOps({
      get: (name: string) =>
        name === "settings"
          ? { describe: () => [{ ns: "some-other" }, { ns: "desktop:agent-team" }], update }
          : undefined,
      on: () => () => {},
    });
    await expect(ops.saveTeamDefault(true)).resolves.toBe("saved");
    expect(update).toHaveBeenCalledWith("desktop:agent-team", { defaultEnabled: true });
  });

  it("does not write an unadvertised namespace and reports failures honestly", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const update = vi.fn(async () => {});
    const unadvertised = new DshOps({
      get: (name: string) =>
        name === "settings" ? { describe: () => [{ ns: "some-other" }], update } : undefined,
      on: () => () => {},
    });
    await expect(unadvertised.saveTeamDefault(true)).resolves.toBe("unsupported");
    expect(update).not.toHaveBeenCalled();

    const noDescribe = new DshOps({
      get: (name: string) => (name === "settings" ? { update } : undefined),
      on: () => () => {},
    });
    await expect(noDescribe.saveTeamDefault(true)).resolves.toBe("unsupported");
    expect(update).not.toHaveBeenCalled();

    const failing = new DshOps({
      get: (name: string) =>
        name === "settings"
          ? {
              describe: () => [{ ns: "agent-team" }],
              update: async () => {
                throw new Error("disk full");
              },
            }
          : undefined,
      on: () => () => {},
    });
    await expect(failing.saveTeamDefault(false)).resolves.toBe("failed");
  });
});

// ─── Bridge end-to-end harness ──────────────────────────────────────────────

interface HarnessOptions {
  initialEnabled?: boolean;
  noSession?: boolean;
  cold?: boolean;
  resumeFails?: boolean;
  withoutAgentTeams?: boolean;
  /** Simulate a subagent binding: `agent` is a child, `rootAgent` its Lead. */
  bindSubagent?: boolean;
  /** Hide `ctx.subagents` from the bridge while the host service keeps its own rootOf. */
  hideSubagentsService?: boolean;
  setEnabledError?: Error | null;
  tasks?: Array<{ status: string }>;
  nativeTeamHandler?: ReturnType<typeof vi.fn>;
  /**
   * DSH 0.4 settings service: `{}` advertises the `agent-team` namespace.
   * Omitted → the pre-0.4 host without the live `defaultEnabled` field.
   */
  settings?: { ns?: string; updateError?: Error } | null;
}

function makeHarness(options: HarnessOptions = {}) {
  const rootAgent: Record<string, unknown> = {
    id: "s-root",
    status: "idle",
    options: { provider: "deepseek", model: "deepseek-chat" },
    ctx: {},
    followup: vi.fn(),
    steer: vi.fn(),
    cancel: vi.fn(),
    whenIdle: async () => {},
    runMaintenance: async <T>(fn: (signal: AbortSignal) => Promise<T>) => fn(new AbortController().signal),
  };
  const events: Array<{ type: string; data: unknown }> = [];
  let enabled = options.initialEnabled ?? false;
  (rootAgent as { session: unknown }).session = {
    seq: 1,
    header: { id: "s-root" },
    append: (type: string, data: unknown) => {
      events.push({ type, data });
      if (type === "team/mode" && data && typeof data === "object") {
        enabled = (data as { enabled: boolean }).enabled;
      }
    },
    snapshotEvents: () => [],
  };

  const childAgent: Record<string, unknown> = {
    ...rootAgent,
    id: "s-child",
    session: {
      seq: 1,
      header: { id: "s-child", origin: "subagent" },
      append: vi.fn(),
    },
  };
  const boundAgent = options.bindSubagent ? childAgent : rootAgent;

  // Host TeamService uses its own injected `ctx.subagents` reference.
  const hostRootOf = (caller: { id: string }) =>
    caller.id === childAgent.id ? rootAgent : caller;
  const rootOf = vi.fn(hostRootOf);

  const setEnabled = vi.fn(async (caller: { id: string }, next: boolean) => {
    if (options.setEnabledError) throw options.setEnabledError;
    const root = hostRootOf(caller);
    if (root !== caller) {
      throw Object.assign(new Error("change Team mode from the root Session"), {
        code: "TEAM_LEAD_REQUIRED",
      });
    }
    if (enabled !== next) {
      (caller as unknown as { session: { append(t: string, d: unknown): void } }).session.append("team/mode", {
        enabled: next,
      });
      enabled = next;
    }
  });

  const agentTeams = {
    isEnabled: vi.fn((caller: { id: string }) => {
      const root = hostRootOf(caller);
      return root === rootAgent && enabled;
    }),
    setEnabled,
  };

  const sessionProjections = {
    snapshot: (_session: unknown, keys?: readonly string[]) => ({
      asOfSeq: 0,
      values:
        !keys || keys.includes("agentTeam")
          ? { agentTeam: { enabled, tasks: options.tasks ?? [] } }
          : {},
    }),
    getProjections: (_session: unknown, keys?: readonly string[]) => ({
      asOfSeq: 0,
      values:
        !keys || keys.includes("agentTeam")
          ? { agentTeam: { enabled, tasks: options.tasks ?? [] } }
          : {},
    }),
  };

  let live = !options.cold;
  const resume = vi.fn(async () => {
    if (options.resumeFails) throw new Error("corrupt session log");
    live = true;
    return { agent: boundAgent };
  });
  const create = vi.fn(async () => {
    live = true;
    return { agent: rootAgent };
  });
  const agents = {
    get: (id: string) => (live && id === boundAgent.id ? boundAgent : undefined),
    list: () => (live ? [boundAgent] : []),
    resume,
    create,
  };

  const commands = {
    find: (_agent: unknown, name: string) =>
      name === "team" && options.nativeTeamHandler
        ? { name: "team", handler: options.nativeTeamHandler }
        : undefined,
    list: () => (options.nativeTeamHandler ? [{ name: "team", description: "native team" }] : []),
    execute: vi.fn(async () => {
      if (options.nativeTeamHandler) {
        await options.nativeTeamHandler();
        return { result: { kind: "success", text: "native team ran" } };
      }
      return undefined;
    }),
  };

  const settingsUpdate = vi.fn(async (_ns: string, _patch: unknown) => {
    if (options.settings?.updateError) throw options.settings.updateError;
  });
  const settings = {
    describe: () => [{ ns: options.settings?.ns ?? "agent-team" }],
    update: settingsUpdate,
  };

  const ctx = {
    get: (name: string): unknown => {
      if (name === "agents") return agents;
      if (name === "agentTeams") return options.withoutAgentTeams ? undefined : agentTeams;
      if (name === "subagents") return options.hideSubagentsService ? undefined : { rootOf };
      if (name === "sessionProjections") return sessionProjections;
      if (name === "commands") return options.nativeTeamHandler ? commands : undefined;
      if (name === "settings") return options.settings ? settings : undefined;
      return undefined;
    },
    on: () => () => {},
  };

  const cfg = defaultConfig();
  cfg.storageDir = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-wx-team-"));
  cfg.mergeSilenceMs = 0;
  temporaryDirs.push(cfg.storageDir);
  const bridge = new WeChatDSHBridge(ctx as never, cfg);
  openBridges.push(bridge);
  const harness = bridge as unknown as {
    token: unknown;
    attachCommands(c: unknown): void;
    state: {
      ensureUser(userId: string, cwd: string): unknown;
      update(userId: string, patch: unknown): void;
      getUser(userId: string): { sessionId: string } | undefined;
    };
    pendingApprovals: Map<string, Array<{ rpcId: string; sessionId: string }>>;
    handleMessage(message: unknown): Promise<void>;
  };
  harness.token = { baseUrl: "https://gw", token: "t", accountId: "b1", userId: "u", savedAt: "" };
  harness.state.ensureUser("u1", "C:\\work");
  if (!options.noSession) {
    harness.state.update("u1", { sessionId: boundAgent.id });
  }
  if (options.nativeTeamHandler) harness.attachCommands(commands);

  async function send(text: string): Promise<string> {
    const before = sendTextMessage.mock.calls.length;
    await harness.handleMessage({
      message_type: MessageType.USER,
      from_user_id: "u1",
      context_token: "ctx-token",
      item_list: [{ type: 1, text_item: { text } }],
    });
    return sendTextMessage.mock.calls
      .slice(before)
      .map((call) => String((call as unknown[])[1]))
      .join("\n");
  }

  return {
    bridge,
    harness,
    send,
    rootAgent,
    childAgent,
    boundAgent,
    agentTeams,
    setEnabled,
    resume,
    create,
    rootOf,
    events,
    settingsUpdate,
    isEnabledNow: () => enabled,
  };
}

describe("/team through WeChat bridge", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("bare /team and /team status report state and task counts without writing", async () => {
    const h = makeHarness({
      initialEnabled: false,
      tasks: [{ status: "pending" }, { status: "completed" }],
    });
    const reply = await h.send("/team");
    expect(reply).toContain("智能体团队协作：已关闭");
    expect(reply).toContain("共 2 个（1 个未完成）");
    expect(h.setEnabled).not.toHaveBeenCalled();
    expect(h.boundAgent.followup).not.toHaveBeenCalled();

    h.isEnabledNow(); // unchanged
    expect(h.isEnabledNow()).toBe(false);
  });

  it("turns on, off, and toggles through ctx.agentTeams.setEnabled and persists team/mode", async () => {
    const h = makeHarness({ initialEnabled: false });

    const onReply = await h.send("/team on");
    expect(onReply).toContain("✅ 已开启智能体团队协作");
    expect(onReply).toContain("token 开销");
    expect(h.setEnabled).toHaveBeenLastCalledWith(h.rootAgent, true);
    expect(h.events).toEqual([{ type: "team/mode", data: { enabled: true } }]);
    expect(h.isEnabledNow()).toBe(true);

    const offReply = await h.send("/team off");
    expect(offReply).toContain("✅ 已关闭智能体团队协作");
    expect(offReply).toContain("已创建的子智能体不会被停止");
    expect(h.setEnabled).toHaveBeenLastCalledWith(h.rootAgent, false);
    expect(h.isEnabledNow()).toBe(false);

    const t1 = await h.send("/team toggle");
    expect(t1).toContain("✅ 已开启智能体团队协作");
    const t2 = await h.send("/team toggle");
    expect(t2).toContain("✅ 已关闭智能体团队协作");
    expect(h.boundAgent.followup).not.toHaveBeenCalled();
  });

  it("is idempotent when already in the requested state", async () => {
    const h = makeHarness({ initialEnabled: true });
    const reply = await h.send("/team on");
    expect(reply).toContain("已经是开启状态，未做更改");
    expect(reply).not.toContain("✅ 已开启");
    expect(h.events).toEqual([]);
    expect(h.isEnabledNow()).toBe(true);
  });

  it("resumes a bound-but-cold session rather than minting a session or running a turn", async () => {
    const h = makeHarness({ cold: true });
    const reply = await h.send("/team on");
    expect(h.resume).toHaveBeenCalledTimes(1);
    expect(h.create).not.toHaveBeenCalled();
    expect(h.setEnabled).toHaveBeenCalledWith(h.rootAgent, true);
    expect(h.boundAgent.followup).not.toHaveBeenCalled();
    expect(reply).toContain("✅ 已开启智能体团队协作");
    expect(h.harness.state.getUser("u1")?.sessionId).toBe("s-root");
  });

  it("asks for a session when none is bound and never creates one", async () => {
    const h = makeHarness({ noSession: true });
    const reply = await h.send("/team on");
    expect(reply).toContain("还没有绑定的会话");
    expect(h.create).not.toHaveBeenCalled();
    expect(h.resume).not.toHaveBeenCalled();
    expect(h.setEnabled).not.toHaveBeenCalled();
    expect(h.boundAgent.followup).not.toHaveBeenCalled();
  });

  it("refuses to mint a replacement when the bound session fails to resume", async () => {
    const h = makeHarness({ cold: true, resumeFails: true });
    const reply = await h.send("/team on");
    expect(reply).toContain("当前绑定的会话暂时无法加载");
    expect(h.create).not.toHaveBeenCalled();
    expect(h.setEnabled).not.toHaveBeenCalled();
    expect(h.harness.state.getUser("u1")?.sessionId).toBe("s-root");
  });

  it("explains clearly when agentTeams is not mounted", async () => {
    const h = makeHarness({ withoutAgentTeams: true });
    const reply = await h.send("/team on");
    expect(reply).toContain("未启用智能体团队协作");
    expect(reply).toContain("agentTeams");
    expect(h.setEnabled).not.toHaveBeenCalled();
    expect(h.boundAgent.followup).not.toHaveBeenCalled();
  });

  it("passes the ROOT agent to setEnabled when bound to a subagent", async () => {
    const h = makeHarness({ bindSubagent: true, initialEnabled: false });
    const reply = await h.send("/team on");
    expect(h.setEnabled).toHaveBeenCalledWith(h.rootAgent, true);
    expect(reply).toContain("✅ 已开启智能体团队协作");
    expect(reply).toContain("已开启");
  });

  it("reports lead-required when the root cannot be resolved and host rejects a child", async () => {
    const h = makeHarness({ bindSubagent: true, hideSubagentsService: true });
    const reply = await h.send("/team on");
    expect(reply).toContain("只能从根会话修改");
    expect(reply).toContain("（未切换）");
    expect(h.setEnabled).toHaveBeenCalledWith(h.childAgent, true);
    expect(h.isEnabledNow()).toBe(false);
    expect(h.boundAgent.followup).not.toHaveBeenCalled();
  });

  it("reports persistence failure honestly and masks secrets in error text", async () => {
    const secretHex = "a".repeat(48);
    const h = makeHarness({ setEnabledError: new Error(`flush failed key=${secretHex}`) });
    const reply = await h.send("/team on");
    expect(reply).toContain("无法确认智能体团队协作设置已保存，请重试");
    expect(reply).toContain("flush failed");
    expect(reply).not.toContain(secretHex);
    expect(reply).not.toContain("✅ 已开启");
    expect(h.boundAgent.followup).not.toHaveBeenCalled();
  });

  it("answers mistyped /team with usage and zero forwarding or switching", async () => {
    const h = makeHarness();
    const reply = await h.send("/team bogus");
    expect(reply).toContain("用法: /team");
    expect(reply).toContain("没有转发给 agent");
    expect(h.setEnabled).not.toHaveBeenCalled();
    expect(h.boundAgent.followup).not.toHaveBeenCalled();
  });

  it("bypasses a pending approval card and leaves it pending", async () => {
    const h = makeHarness();
    h.harness.pendingApprovals.set("u1", [{ rpcId: "rpc-1", sessionId: "s-root" }]);
    const reply = await h.send("/team on");
    expect(reply).toContain("✅ 已开启智能体团队协作");
    expect(h.harness.pendingApprovals.get("u1")).toHaveLength(1);
  });

  it("runs the local /team instead of a same-named native command", async () => {
    const nativeTeamHandler = vi.fn();
    const h = makeHarness({ nativeTeamHandler });
    const reply = await h.send("/team on");
    expect(nativeTeamHandler).not.toHaveBeenCalled();
    expect(h.setEnabled).toHaveBeenCalledWith(h.rootAgent, true);
    expect(reply).toContain("✅ 已开启智能体团队协作");
  });

  it("stands down completely while /raw passthrough is active", async () => {
    const h = makeHarness();
    await h.send("/raw on");
    sendTextMessage.mockClear();
    await h.send("/team on");
    expect(h.setEnabled).not.toHaveBeenCalled();
    expect(h.boundAgent.followup).toHaveBeenCalledTimes(1);
    await h.send("/raw off");
    expect(h.setEnabled).not.toHaveBeenCalled();
  });

  it("also saves the choice as the new-root default on DSH 0.4 (on / off / toggle)", async () => {
    const h = makeHarness({ settings: {} });
    const onReply = await h.send("/team on");
    expect(h.settingsUpdate).toHaveBeenLastCalledWith("agent-team", { defaultEnabled: true });
    expect(onReply).toContain("已设为新根会话的默认值");
    await h.send("/team off");
    expect(h.settingsUpdate).toHaveBeenLastCalledWith("agent-team", { defaultEnabled: false });
    await h.send("/team toggle");
    expect(h.settingsUpdate).toHaveBeenLastCalledWith("agent-team", { defaultEnabled: true });
    expect(h.settingsUpdate).toHaveBeenCalledTimes(3);
    // Status is a read: it must not write the default either.
    await h.send("/team status");
    expect(h.settingsUpdate).toHaveBeenCalledTimes(3);
  });

  it("saves the default even when the current session is already in that state", async () => {
    const h = makeHarness({ initialEnabled: true, settings: {} });
    const reply = await h.send("/team on");
    expect(reply).toContain("已经是开启状态，未做更改");
    expect(h.settingsUpdate).toHaveBeenCalledWith("agent-team", { defaultEnabled: true });
    expect(reply).toContain("已设为新根会话的默认值");
  });

  it("keeps the current session's switch when saving the default fails, and says the default is unconfirmed", async () => {
    const secret = "b".repeat(48);
    const h = makeHarness({ settings: { updateError: new Error(`disk full key=${secret}`) } });
    const reply = await h.send("/team on");
    expect(reply).toContain("✅ 已开启智能体团队协作");
    expect(reply).toContain("当前会话已切换，但无法确认新会话的默认值是否已保存");
    expect(reply).not.toContain(secret);
    expect(h.isEnabledNow()).toBe(true);
    expect(h.events).toEqual([{ type: "team/mode", data: { enabled: true } }]);
  });

  it("never writes the default when the switch itself was refused or no session is bound", async () => {
    const refused = makeHarness({ settings: {}, setEnabledError: new Error("flush failed") });
    await refused.send("/team on");
    expect(refused.settingsUpdate).not.toHaveBeenCalled();

    const none = makeHarness({ settings: {}, noSession: true });
    await none.send("/team on");
    expect(none.settingsUpdate).not.toHaveBeenCalled();

    const lead = makeHarness({ settings: {}, bindSubagent: true, hideSubagentsService: true });
    await lead.send("/team on");
    expect(lead.settingsUpdate).not.toHaveBeenCalled();
  });

  it("only writes the default when describe advertises the agent-team row (0.3 hosts stay silent)", async () => {
    const oldHost = makeHarness({ settings: { ns: "some-other" } });
    const reply = await oldHost.send("/team on");
    expect(oldHost.settingsUpdate).not.toHaveBeenCalled();
    expect(reply).not.toContain("默认值");

    const noSettings = makeHarness({});
    const plain = await noSettings.send("/team on");
    expect(plain).not.toContain("默认值");
  });

  it("uses a profile-prefixed agent-team namespace if that is the advertised row", async () => {
    const h = makeHarness({ settings: { ns: "desktop:agent-team" } });
    const reply = await h.send("/team off");
    expect(h.settingsUpdate).toHaveBeenCalledWith("desktop:agent-team", { defaultEnabled: false });
    expect(reply).toContain("已设为新根会话的默认值");
  });
});
