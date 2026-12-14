/**
 * DSH 0.3 compatibility seams:
 *
 *  - `sessionProjectionCache.cachedSnapshot` was removed in 0.3; listing
 *    hints must come from `sessionProjections.getProjectionsFromCache`.
 *  - `agentPresets.select` now uses `agentPresetSelectable`, not
 *    `turnBoundary.lastTurn > 0`, so a history session that records no
 *    preset remains switchable.
 *
 * These tests exercise the structural service surfaces directly; they do
 * not need a running host.
 */

import { describe, expect, it } from "vitest";
import { DshOps } from "../src/dsh/ops.js";

interface ListHint {
  title?: string;
  lastUserMessageTime?: number;
}

const HEADER = {
  version: 4,
  id: "session-0.3-compat",
  createdAt: 100,
  cwd: "C:\\work",
  agentPreset: "cordis",
};

function makeOps(services: Record<string, unknown>): DshOps {
  const ctx = {
    get: <T,>(name: string): T | undefined => services[name] as T | undefined,
    on: () => () => {},
  };
  return new DshOps(ctx as never);
}

function listHint(ops: DshOps, header = HEADER): ListHint | undefined {
  return (
    ops as unknown as {
      cachedListHint(h: typeof header): ListHint | undefined;
    }
  ).cachedListHint(header);
}

function sessionStarted(ops: DshOps): boolean {
  return ops.sessionStarted({
    seq: 0,
    header: HEADER,
    snapshotEvents: () => [{ type: "user/message" }],
  } as never);
}

describe("0.3 projection-cache listing hints", () => {
  it("reads title and last activity through getProjectionsFromCache", () => {
    const calls: unknown[] = [];
    const ops = makeOps({
      sessionProjections: {
        snapshot: () => ({ asOfSeq: 0, values: {} }),
        getProjectionsFromCache: (header: unknown, keys: unknown, options: unknown) => {
          calls.push({ header, keys, options });
          return {
            asOfSeq: 7,
            values: {
              title: "新版缓存标题",
              sessionListMetadata: { lastPromptAt: 1700000000000 },
            },
          };
        },
      },
      sessionProjectionCache: {
        cachedSnapshot: () => {
          throw new Error("legacy cache must not be touched when the new API exists");
        },
      },
    });

    expect(listHint(ops)).toEqual({
      title: "新版缓存标题",
      lastUserMessageTime: 1700000000000,
    });
    expect(calls).toEqual([
      {
        header: HEADER,
        keys: ["title", "sessionListMetadata"],
        options: { acceptLowerFormatVersion: true },
      },
    ]);
  });

  it("falls back to the 0.2.x cache service when the new API is absent", () => {
    const ops = makeOps({
      sessionProjections: {
        snapshot: () => ({ asOfSeq: 0, values: {} }),
      },
      sessionProjectionCache: {
        cachedSnapshot: () => ({ values: { title: "旧缓存标题" } }),
      },
    });

    expect(listHint(ops)).toEqual({ title: "旧缓存标题" });
  });

  it("falls through to the old cache when the new read throws", () => {
    const ops = makeOps({
      sessionProjections: {
        snapshot: () => ({ asOfSeq: 0, values: {} }),
        getProjectionsFromCache: () => {
          throw new Error("cache unavailable");
        },
      },
      sessionProjectionCache: {
        cachedSnapshot: () => ({ values: { title: "兜底标题" } }),
      },
    });

    expect(listHint(ops)).toEqual({ title: "兜底标题" });
  });
});

describe("0.3 /preset switch predicate", () => {
  it("keeps a history session selectable when it records no preset", () => {
    const ops = makeOps({
      sessionProjections: {
        snapshot: () => ({ asOfSeq: 0, values: {} }),
        stateOf: (_session: unknown, key: string) =>
          key === "agentPresetSelectable"
            ? "unrecorded"
            : key === "turnBoundary"
              ? { openTurnStartSeq: null, lastTurn: 9 }
              : undefined,
      },
    });

    expect(sessionStarted(ops)).toBe(false);
  });

  it("keeps a recorded preset selectable before its first turn", () => {
    const ops = makeOps({
      sessionProjections: {
        snapshot: () => ({ asOfSeq: 0, values: {} }),
        stateOf: (_session: unknown, key: string) =>
          key === "agentPresetSelectable" ? "recorded" : undefined,
      },
    });

    expect(sessionStarted(ops)).toBe(false);
  });

  it("locks a session whose recorded preset has started", () => {
    const ops = makeOps({
      sessionProjections: {
        snapshot: () => ({ asOfSeq: 0, values: {} }),
        stateOf: (_session: unknown, key: string) =>
          key === "agentPresetSelectable" ? "started" : undefined,
      },
    });

    expect(sessionStarted(ops)).toBe(true);
  });

  it("locks while a turn is open even if the session still records no preset", () => {
    const ops = makeOps({
      sessionProjections: {
        snapshot: () => ({ asOfSeq: 0, values: {} }),
        stateOf: (_session: unknown, key: string) =>
          key === "agentPresetSelectable"
            ? "unrecorded"
            : key === "turnBoundary"
              ? { openTurnStartSeq: 3, lastTurn: 1 }
              : undefined,
      },
    });

    expect(sessionStarted(ops)).toBe(true);
  });

  it("reads the wire boolean from snapshot when stateOf is unavailable", () => {
    const ops = makeOps({
      sessionProjections: {
        snapshot: () => ({ asOfSeq: 0, values: { agentPresetSelectable: true } }),
      },
    });

    expect(sessionStarted(ops)).toBe(false);
  });

  it("keeps the 0.2.x turnBoundary fallback when the new projection is absent", () => {
    const ops = makeOps({
      sessionProjections: {
        snapshot: () => ({ asOfSeq: 0, values: {} }),
        stateOf: (_session: unknown, key: string) =>
          key === "turnBoundary" ? { openTurnStartSeq: null, lastTurn: 2 } : undefined,
      },
    });

    expect(sessionStarted(ops)).toBe(true);
  });

  it("falls back to the event fold when no projection exists", () => {
    const ops = makeOps({
      sessionProjections: {
        snapshot: () => ({ asOfSeq: 0, values: {} }),
      },
    });

    expect(sessionStarted(ops)).toBe(true);
  });
});
