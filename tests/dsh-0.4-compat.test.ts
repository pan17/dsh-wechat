/**
 * DSH 0.4.0-rc.1 — Workspace directories moved off `Workspace.path`.
 *
 * 0.4 Workspaces expose `defaultEnvironmentId` instead; their main directory
 * comes from `workspaceRegistry.environments.mainDirectory(id)` and their
 * complete directory list from `environments.get(id).resources` (`kind: "dir"`).
 * These tests drive the helpers and the WeChat-facing consumers with
 * 0.4-shaped workspaces (NO `path` property at all) and keep the 0.3 fallback
 * covered.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const sendTextMessage = vi.fn().mockResolvedValue(undefined);
const sendMediaMessage = vi.fn().mockResolvedValue(undefined);

vi.mock("../src/weixin/send.js", () => ({
  sendTextMessage: (...args: unknown[]) => sendTextMessage(...args),
  sendMediaMessage: (...args: unknown[]) => sendMediaMessage(...args),
  splitText: (text: string, maxLen: number) =>
    text.length <= maxLen ? [text] : [text.slice(0, maxLen), text.slice(maxLen)],
}));

import { WeChatDSHBridge } from "../src/bridge/bridge.js";
import { DshOps, type Workspace } from "../src/dsh/ops.js";
import { defaultConfig } from "../src/config.js";

const tempDirs: string[] = [];
const bridges: WeChatDSHBridge[] = [];

function tmpDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const bridge of bridges.splice(0)) await bridge.stop().catch(() => {});
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  vi.clearAllMocks();
});

const lastReply = () => String(sendTextMessage.mock.calls.at(-1)?.[1] ?? "");

function opsWith(services: Record<string, unknown>): DshOps {
  return new DshOps({ get: (name: string) => services[name], on: () => () => {} } as never);
}

// ─── DshOps helpers ─────────────────────────────────────────────────────────

describe("DSH 0.4 workspace environments", () => {
  const environment = {
    id: "env-1",
    resources: [
      { kind: "dir", path: "C:\\main" },
      { kind: "file", path: "C:\\readme.md" },
      { kind: "dir", path: "D:\\extra" },
    ],
  };
  const workspace = {
    id: "w1",
    title: "work",
    createdAt: "2026-12-01T00:00:00.000Z",
    sessionIds: [],
    defaultEnvironmentId: "env-1",
  } as unknown as Workspace;

  function environments(overrides: Record<string, unknown> = {}) {
    return {
      mainDirectory: vi.fn((id: string) => (id === "env-1" ? "C:\\main" : undefined)),
      get: vi.fn((id: string) => (id === "env-1" ? environment : undefined)),
      require: vi.fn((id: string) => {
        if (id === "env-1") return environment;
        throw new Error("no such environment");
      }),
      ...overrides,
    };
  }

  it("reads the main directory from the workspace's default environment", () => {
    const env = environments();
    const ops = opsWith({ workspaceRegistry: { environments: env } });
    expect(ops.workspaceMainDirectory(workspace)).toBe("C:\\main");
    expect(env.mainDirectory).toHaveBeenCalledWith("env-1");
  });

  it("lists every directory resource of the default environment", () => {
    const ops = opsWith({ workspaceRegistry: { environments: environments() } });
    expect(ops.workspaceDirectories(workspace)).toEqual(["C:\\main", "D:\\extra"]);
  });

  it("falls back to the legacy Workspace.path for older hosts", () => {
    const legacy = {
      id: "w0",
      title: "old",
      createdAt: "",
      sessionIds: [],
      path: "E:\\legacy",
    } as unknown as Workspace;
    const ops = opsWith({ workspaceRegistry: { environments: environments() } });
    expect(ops.workspaceMainDirectory(legacy)).toBe("E:\\legacy");
    expect(ops.workspaceDirectories(legacy)).toEqual(["E:\\legacy"]);
    // A host without any workspace registry at all still serves legacy paths.
    expect(opsWith({}).workspaceMainDirectory(legacy)).toBe("E:\\legacy");
  });

  it("falls back to the first directory resource when mainDirectory is not exposed", () => {
    const env = environments();
    delete (env as { mainDirectory?: unknown }).mainDirectory;
    const ops = opsWith({ workspaceRegistry: { environments: env } });
    expect(ops.workspaceMainDirectory(workspace)).toBe("C:\\main");
    expect(ops.workspaceDirectories(workspace)).toEqual(["C:\\main", "D:\\extra"]);
  });

  it("returns undefined / [] when the default environment is missing or unknown", () => {
    const ops = opsWith({ workspaceRegistry: { environments: environments() } });
    const unknown = { ...workspace, defaultEnvironmentId: "env-unknown" } as Workspace;
    expect(ops.workspaceMainDirectory(unknown)).toBeUndefined();
    expect(ops.workspaceDirectories(unknown)).toEqual([]);
    const orphan = { ...workspace, defaultEnvironmentId: undefined } as Workspace;
    expect(ops.workspaceMainDirectory(orphan)).toBeUndefined();
    expect(ops.workspaceDirectories(orphan)).toEqual([]);
  });
});

// ─── /workspace through the bridge ──────────────────────────────────────────

function makeBridge(services: Record<string, unknown>): WeChatDSHBridge {
  const dir = tmpDir("dsh-wx-04-");
  const ctx = { get: (name: string) => services[name], on: () => () => {} };
  const cfg = defaultConfig();
  cfg.storageDir = dir;
  cfg.mergeSilenceMs = 0;
  const bridge = new WeChatDSHBridge(ctx as never, cfg);
  (bridge as unknown as { token: unknown }).token = {
    baseUrl: "https://gw",
    token: "t",
    accountId: "b1",
    userId: "u",
    savedAt: "",
  };
  bridges.push(bridge);
  return bridge;
}

describe("/workspace on DSH 0.4 workspaces (no path)", () => {
  it("lists environment directories and restores the chosen workspace's own session when two share a directory", async () => {
    const shared = tmpDir("dsh-wx-04-ws-");
    const workspaces = [
      { id: "w-one", title: "one", createdAt: "", sessionIds: ["s-one"], defaultEnvironmentId: "env-one" },
      { id: "w-two", title: "two", createdAt: "", sessionIds: ["s-two"], defaultEnvironmentId: "env-two" },
    ];
    const environments = new Map<string, unknown>([
      ["env-one", { id: "env-one", resources: [{ kind: "dir", path: shared }] }],
      ["env-two", { id: "env-two", resources: [{ kind: "dir", path: shared }] }],
    ]);
    const workspaceRegistry = {
      list: () => workspaces,
      archivedSessionIds: [] as string[],
      environments: {
        get: (id: string) => environments.get(id),
        require: (id: string) => environments.get(id),
        mainDirectory: () => shared,
      },
    };
    const bridge = makeBridge({ workspaceRegistry, agents: { get: () => undefined } });
    const internals = bridge as unknown as {
      state: {
        ensureUser(u: string, cwd: string): unknown;
        getUser(u: string): { sessionId: string; cwd: string };
      };
      ops: { readSessionTitle(id: string): Promise<string | undefined> };
      handleWorkspaceCommand(u: string, cmd: { kind: "list" } | { kind: "switch"; target: string }): Promise<void>;
    };
    internals.state.ensureUser("u1", shared);
    internals.ops.readSessionTitle = async (id: string) => (id === "s-two" ? "第二个" : "第一个");

    await internals.handleWorkspaceCommand("u1", { kind: "list" });
    expect(lastReply()).toContain(`one — ${shared}`);
    expect(lastReply()).toContain(`two — ${shared}`);

    await internals.handleWorkspaceCommand("u1", { kind: "switch", target: "2" });
    expect(internals.state.getUser("u1").sessionId).toBe("s-two");
    expect(internals.state.getUser("u1").cwd).toBe(shared);
    expect(lastReply()).toContain("已切换到工作区");
    expect(lastReply()).toContain("two");
    expect(lastReply()).toContain("已恢复会话: 第二个（s-two）");

    // Both workspaces share one main directory; after the switch the 「当前」
    // marker must follow session ownership, not just the directory spelling.
    await internals.handleWorkspaceCommand("u1", { kind: "list" });
    const rows = lastReply().split("\n").filter((line) => /^\d+\. /.test(line));
    expect(rows[1]).toContain("◀ 当前");
    expect(rows[0]).not.toContain("◀ 当前");
  });
});

// ─── send_wechat roots: every directory of the default environment ─────────

describe("send_wechat roots from 0.4 workspace environments", () => {
  it("accepts a file in a secondary directory resource of the default environment", async () => {
    const main = tmpDir("dsh-wx-04-main-");
    const extra = tmpDir("dsh-wx-04-extra-");
    const file = path.join(extra, "report.txt");
    fs.writeFileSync(file, "ok");
    const workspace = {
      id: "w1",
      title: "work",
      createdAt: "",
      sessionIds: [],
      defaultEnvironmentId: "env-1",
    };
    const workspaceRegistry = {
      list: () => [workspace],
      archivedSessionIds: [] as string[],
      environments: {
        mainDirectory: () => main,
        get: () => ({
          id: "env-1",
          resources: [
            { kind: "dir", path: main },
            { kind: "dir", path: extra },
          ],
        }),
        require: () => ({ id: "env-1", resources: [] }),
      },
    };
    const bridge = makeBridge({ workspaceRegistry });
    const state = (bridge as unknown as {
      state: { ensureUser(u: string, cwd: string): unknown; update(u: string, p: unknown): void };
    }).state;
    state.ensureUser("u1", main);
    state.update("u1", { sessionId: "wx-s1" });

    const result = await bridge.handleSendWeChat("wx-s1", { file_path: file });
    expect(result.ok).toBe(true);
    expect(sendMediaMessage).toHaveBeenCalled();
  });

  it("still refuses a file outside every workspace directory", async () => {
    const main = tmpDir("dsh-wx-04-main-");
    const outside = tmpDir("dsh-wx-04-outside-");
    const file = path.join(outside, "secret.txt");
    fs.writeFileSync(file, "no");
    const workspace = {
      id: "w1",
      title: "work",
      createdAt: "",
      sessionIds: [],
      defaultEnvironmentId: "env-1",
    };
    const workspaceRegistry = {
      list: () => [workspace],
      archivedSessionIds: [] as string[],
      environments: {
        mainDirectory: () => main,
        get: () => ({ id: "env-1", resources: [{ kind: "dir", path: main }] }),
        require: () => ({ id: "env-1", resources: [] }),
      },
    };
    const bridge = makeBridge({ workspaceRegistry });
    const state = (bridge as unknown as {
      state: { ensureUser(u: string, cwd: string): unknown; update(u: string, p: unknown): void };
    }).state;
    state.ensureUser("u1", main);
    state.update("u1", { sessionId: "wx-s1" });

    const result = await bridge.handleSendWeChat("wx-s1", { file_path: file });
    expect(result.ok).toBe(false);
    expect(result.message).toContain("outside the calling session's workspace");
  });
});
