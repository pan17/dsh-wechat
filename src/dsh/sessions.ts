/**
 * DSH session mapper: binds a WeChat user to a live DSH agent.
 *
 * Creates fresh agents through `ctx.agents.create` (minting a durable
 * session id) or resumes persisted ones through `ctx.agents.resume` after
 * a DSH restart. All service access goes through `ctx.get(...)` with
 * undefined checks — this plugin has zero runtime coupling to
 * `@deepseek-ai/*` packages.
 */

import crypto from "node:crypto";
import { createUserMessage } from "./messages.js";
import type { BusyEnterBehavior } from "./ops.js";
import type {
  Agent,
  AgentHandle,
  AgentSessionLike,
  ContentBlock,
  CreateAgentOptions,
  ModelSelectionView,
  ResumeAgentOptions,
  SessionProjectionService,
} from "./types.js";
import { modelSelectionFromProjection } from "./types.js";
import type { UserState } from "../state.js";

/** Minimal structural surface of the `agents` registry service. */
export interface AgentsService {
  create(options: CreateAgentOptions): Promise<AgentHandle>;
  resume(options: ResumeAgentOptions): Promise<AgentHandle>;
  get(id: string): Agent | undefined;
  list(): Agent[];
}

/** Minimal structural surface of `ctx` (Cordis). */
export interface BridgeContext {
  get<T = unknown>(name: string): T | undefined;
  on(event: string, listener: (...args: unknown[]) => unknown): () => void;
}

/**
 * Why a bound session was retired in favor of a fresh one.
 *
 * - `archived` — the session is in the GUI archive set. The host hides it from
 *   every list and (0.2.2+) its `ArchivedSessionGate` rejects the step before
 *   any model request, so the turn dies as `blocked` with no reply.
 * - `cwd-mismatch` — the session's recorded cwd is not inside the workspace
 *   the binding points at. The host refuses to attach it, and the resumed
 *   agent then never consumes the inbox: every message disappears silently.
 * - `unreadable` — resume itself failed (corrupt / missing / invalid log).
 */
export type SessionReplaceReason = "archived" | "cwd-mismatch" | "unreadable";

/** Result of {@link AgentStore.ensure}. */
export interface EnsureAgentResult {
  readonly agent: Agent | undefined;
  /**
   * Previous bound session id that could not be used, when a replacement
   * session was minted (`replaceOnResumeFailure: true`). Absent when the
   * bound session loaded, or when replacement was not requested.
   */
  readonly replacedSessionId?: string;
  /** Why {@link replacedSessionId} was retired; set only alongside it. */
  readonly replacedReason?: SessionReplaceReason;
}

/**
 * Host wording for "this session's recorded cwd is not inside the workspace
 * you asked for" (`cannot attach session …: its cwd resolves to …`).
 *
 * Matched by message rather than by error class: the bridge has no runtime
 * `@deepseek-ai/*` import, and the class is host-internal. Only the cwd clause
 * is treated as fatal — a registry that merely failed to create a workspace
 * must not cost the user their binding.
 */
const WORKSPACE_CWD_MISMATCH = /cwd resolves to/i;

/** Options for {@link AgentStore.ensure}. */
export interface EnsureAgentOptions {
  /**
   * When the bound session fails to resume (corrupt log, missing file,
   * persistence validation), clear the binding and create a fresh session
   * instead of leaving the user stuck. Used by the inbound message path.
   * Management commands that name a specific session (`/s switch`) leave
   * this off so a failed load does not silently mint a different id.
   */
  readonly replaceOnResumeFailure?: boolean;
}

/** Minimal workspace entity surface (dsh-workspace). */
interface WorkspaceEntity {
  readonly title: string;
  readonly sessionIds: readonly string[];
  attachSession(sessionId: string): Promise<void>;
}

/**
 * Mint a durable session id for a WeChat-bound session — the SAME format the
 * GUI uses (`session-<uuid>`, the same mint the session controller uses). Uniform
 * ids keep WeChat-created sessions indistinguishable from GUI-created ones
 * everywhere (lists, workspace accounting, log exports).
 */
export function mintSessionId(): string {
  return `session-${crypto.randomUUID()}`;
}

export class AgentStore {
  private readonly ensuring = new Map<string, Promise<EnsureAgentResult>>();

  constructor(
    private readonly ctx: BridgeContext,
    /**
     * Called whenever an Agent is ready (created, resumed or reused) so the
     * bridge can drop state that is stale for a host-fixed selection.
     */
    private readonly onAgentReady?: (agent: Agent) => void,
  ) {}

  private agents(): AgentsService | undefined {
    return this.ctx.get<AgentsService>("agents");
  }

  /** The live agent for a bound user state, if any. */
  get(user: UserState): Agent | undefined {
    if (!user.sessionId) return undefined;
    return this.agents()?.get(user.sessionId);
  }

  /**
   * Ensure a live agent for the user state. Creates a fresh session when
   * none is bound yet; resumes the persisted session otherwise.
   * Returns `{ agent }` (agent undefined when the agents service is
   * unavailable or create/resume failed). With `replaceOnResumeFailure`,
   * a corrupt or unreadable bound session is unbound and replaced.
   */
  ensure(user: UserState, options?: EnsureAgentOptions): Promise<EnsureAgentResult> {
    // Serialize check/create for this user. Re-read the mutable binding after
    // the previous call finishes, including its resume-failure replacement.
    const previous = this.ensuring.get(user.userId);
    const run = (previous ?? Promise.resolve()).then(
      () => this.ensureNow(user, options),
      () => this.ensureNow(user, options),
    ).then((result) => {
      if (result.agent) this.onAgentReady?.(result.agent);
      return result;
    });
    this.ensuring.set(user.userId, run);
    const clear = (): void => {
      if (this.ensuring.get(user.userId) === run) this.ensuring.delete(user.userId);
    };
    void run.then(clear, clear);
    return run;
  }

  private async ensureNow(user: UserState, options?: EnsureAgentOptions): Promise<EnsureAgentResult> {
    const agents = this.agents();
    if (!agents) return { agent: undefined };

    let replacedSessionId: string | undefined;
    let replacedReason: SessionReplaceReason | undefined;

    // The GUI archive set is invisible to `agents.get()` / `agents.resume()`:
    // an archived session whose agent is still in memory is reused as if
    // nothing happened, and after a restart it resumes just as happily. The
    // user, though, has told DSH "this conversation is over" — and on 0.2.2+
    // every turn of it is ended as `blocked` before the first step. Retire the
    // binding instead of feeding a session nothing will ever answer from.
    if (user.sessionId && this.sessionArchived(user.sessionId)) {
      if (!options?.replaceOnResumeFailure) return { agent: undefined };
      console.error(`[dsh-wechat] bound session ${user.sessionId} is archived; minting a replacement`);
      replacedSessionId = user.sessionId;
      replacedReason = "archived";
      user.sessionId = "";
    }

    if (user.sessionId) {
      const live = agents.get(user.sessionId);
      if (live) return { agent: live };
      let handle: AgentHandle | undefined;
      try {
        handle = await agents.resume({
          resumeSessionId: user.sessionId,
          setup: agentSetup,
        });
      } catch (err) {
        console.error(`[dsh-wechat] resume session ${user.sessionId} failed: ${String(err)}`);
        if (!options?.replaceOnResumeFailure) return { agent: undefined };
        replacedSessionId = user.sessionId;
        replacedReason = "unreadable";
        user.sessionId = "";
      }
      if (handle) {
        const attachError = await this.attachToWorkspace(user.cwd, user.sessionId);
        if (attachError && WORKSPACE_CWD_MISMATCH.test(attachError) && options?.replaceOnResumeFailure) {
          // The binding and the session disagree about where this conversation
          // lives (`/workspace switch` before this check existed, or a session
          // moved in the GUI). The host refused the attach; measured behavior
          // on 0.2.1 was an agent loop that never consumed the inbox — a
          // silent black hole. Treat it exactly like an unreadable log.
          console.error(
            `[dsh-wechat] bound session ${user.sessionId} does not belong to ${user.cwd}: ${attachError}`,
          );
          replacedSessionId = user.sessionId;
          replacedReason = "cwd-mismatch";
          user.sessionId = "";
        } else {
          return { agent: handle.agent };
        }
      }
    }

    try {
      // The preset this session will actually run: the deployment default
      // (settings document first — the same one the GUI edits and /preset
      // switch writes). Recording it in the header (like the GUI's
      // composeAgent does) keeps /session list's Preset column populated and
      // makes a later resume mount the same composition.
      const rosterDefault = this.ctx.get<{ defaultId?: string }>("agentPresets")?.defaultId;
      const presetForSession = rosterDefault;
      const sessionId = mintSessionId();
      const handle = await agents.create({
        sessionId,
        meta: {
          cwd: user.cwd,
          ...(presetForSession ? { agentPreset: presetForSession } : {}),
        },
        setup: agentSetup,
      });
      // Persist the binding so a later restart resumes this session.
      user.sessionId = sessionId;
      await this.attachToWorkspace(user.cwd, sessionId);
      return { agent: handle.agent, replacedSessionId, replacedReason };
    } catch (err) {
      console.error(`[dsh-wechat] create session failed: ${String(err)}`);
      return { agent: undefined, replacedSessionId, replacedReason };
    }
  }

  /**
   * Whether the GUI archive set hides this session.
   *
   * Read straight from dsh-workspace's registry (the same set the sidebar and
   * `/s list` filter on). A host without the registry, or without the field,
   * archives nothing — which is the truthful reading, not an error.
   */
  private sessionArchived(sessionId: string): boolean {
    try {
      const archived = this.ctx.get<{ archivedSessionIds?: readonly string[] }>("workspaceRegistry")
        ?.archivedSessionIds;
      return Array.isArray(archived) && archived.includes(sessionId);
    } catch {
      // A failing registry must not take every message down with it: "cannot
      // prove it is archived" degrades to the pre-existing reuse behavior.
      return false;
    }
  }

  /**
   * Account the session to the workspace owning `cwd` (create it on first
   * use), exactly like the GUI's session.create remote does via
   * `workspace.attachSession`. Without this, WeChat-created sessions fall
   * into the sidebar's "ungrouped" bucket: the workspace registry derives
   * membership from its durable `sessionIds` records, which only
   * `attachSession` (or the startup bootstrap) populates.
   *
   * Returns the host's error message when the attach was refused (the caller
   * decides whether that is fatal — only a cwd mismatch is), or `undefined`
   * on success and on non-attach faults.
   */
  private async attachToWorkspace(cwd: string, sessionId: string): Promise<string | undefined> {
    const registry = this.ctx.get<{
      create(path: string, title?: string): Promise<WorkspaceEntity>;
      resolveByPath(path: string): Promise<WorkspaceEntity | undefined>;
      resolveBySession?(sessionId: string): WorkspaceEntity | undefined;
    }>("workspaceRegistry");
    if (!registry) return undefined;
    try {
      // DSH 0.4: a Session belongs to the workspace that accounts its id,
      // whatever directory it works in. Membership is by id now, so a resumed
      // session may already be owned; `attachSession` would throw
      // WorkspaceSessionOwnedError, and the existing membership is exactly
      // what we want. Older hosts have no resolveBySession and keep the
      // cwd-based path below.
      if (registry.resolveBySession?.(sessionId)) return undefined;
      let workspace = await registry.resolveByPath(cwd);
      if (!workspace) workspace = await registry.create(cwd);
      await workspace.attachSession(sessionId);
      return undefined;
    } catch (err) {
      // Non-fatal by default: the session still works, it just shows ungrouped.
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[dsh-wechat] attach session ${sessionId} to workspace failed: ${message}`);
      return message;
    }
  }

  /**
   * Deliver a user-role message to the agent.
   *
   * `mode` mirrors the DSH `ui-conversation.busyEnter` preference (the GUI's
   * 「繁忙时 Enter 键行为」): `"queue"` routes through `agent.followup` — an
   * ordinary follow-up turn, the behavior while idle and the historical
   * default; `"steer"` routes through `agent.steer` — an idle driver starts a
   * turn, a running driver consumes the message at its nearest step boundary
   * (a closed window degrades to the next waking queue turn, never lost).
   * The caller resolves the mode from agent.status + the shared setting.
   */
  followup(
    agent: Agent,
    content: ContentBlock[],
    mode: BusyEnterBehavior = "queue",
    onCreated?: (messageId: string) => void,
  ): string {
    const message = createUserMessage({
      content,
      // kind 'user' — identical to messages sent from the GUI chat box, so
      // the WeChat user's messages render as ordinary user messages (a
      // 'plugin' source renders as "context injection" in the GUI).
      source: { kind: "user" },
    });
    // Record the minted id BEFORE followup/steer. Those calls synchronously
    // emit `agent/inbox/spliced`; the surface-prompt marker must already
    // know this id or the splice handler treats the WeChat message as GUI.
    onCreated?.(message.id);
    if (mode === "steer") {
      agent.steer(message);
    } else {
      agent.followup(message);
    }
    return message.id;
  }
}

/**
 * Agent-scoped composition applied to every WeChat-bound session (fresh
 * create or resume): a preset mount joins the agent to its recorded (or
 * deployment-default) agent preset so the preset's tools and prompt sections
 * cover it — the same composition the GUI's `composeAgent` installs — and a
 * model-selection pair of waterfalls keeps the prompt variables and request
 * routing populated exactly like the GUI does. Registered on the agent's own
 * scoped context so it never leaks into other sessions.
 *
 * NOTE: the WeChat surface prompt ("you are chatting through WeChat") is NOT
 * registered here anymore — it lives in a global dynamic runtime context
 * registered by index.ts (`dsh-wechat-surface`), whose text is evaluated per assembly
 * from the bridge's per-session message-source map. That makes the prompt
 * follow the *message source* (WeChat vs GUI), so any session — old or new,
 * GUI- or WeChat-created — gets the WeChat prompt exactly while WeChat
 * messages drive it, and never while GUI messages drive it.
 */
/**
 * DSH 0.1.5 removed `ctx.agent`; `setup` now receives `(agentCtx, agent)`.
 * Fall back to the legacy context property so a 0.1.2 host still works.
 */
function setupAgent(agentCtx: unknown, agent?: Agent): Agent | undefined {
  if (agent) return agent;
  const legacy = (agentCtx as { agent?: Agent } | undefined)?.agent;
  return legacy;
}

/**
 * Give a session that has no route at all a durable model selection.
 *
 * DSH 0.2.2 stops a step before any waterfall runs when the Agent has no
 * route: `preStep` reads `agent.model.current()` and throws "has no
 * provider/model: set AgentOptions.provider and AgentOptions.model or record
 * a model selection". `current()` only reads a recorded `model/selection` or
 * `AgentOptions` — never the log's request header. A WeChat-minted session is
 * created with neither (the bridge never knew the deployment route), and the
 * `agent/request` rewrite that used to fill it in at request time is gone, so
 * the first turn of every new session died.
 *
 * Record what the session would have run on anyway, in the same cascade the
 * bridge reports elsewhere: keep an existing route untouched, otherwise take
 * the resumed session's last request header (a legacy session keeps its
 * historical model), then the deployment default the GUI's new-session path
 * uses. Writing the selection is the GUI's own durable record, so the picker
 * shows it too.
 */
function seedModelSelection(
  ctx: { get?: <T = unknown>(name: string) => T | undefined },
  agent: Agent | undefined,
): void {
  const model = (
    agent as unknown as
      | {
          model?: {
            current(): unknown;
            select(selection: ModelSelectionView): void;
          };
        }
      | undefined
  )?.model;
  if (!model || typeof model.current !== "function" || typeof model.select !== "function") {
    return; // pre-0.2.2 host: the request waterfall owns the route instead.
  }
  try {
    if (model.current() !== undefined) return;
    const logged = (
      agent as unknown as
        | {
            session?: {
              requestHeader?():
                | { config?: { provider?: string; model?: string; reasoningEffort?: string } }
                | undefined;
            };
          }
        | undefined
    )?.session?.requestHeader?.()?.config;
    const candidate: ModelSelectionView | undefined =
      logged?.provider && logged.model
        ? {
            provider: logged.provider,
            model: logged.model,
            ...(logged.reasoningEffort ? { reasoningEffort: logged.reasoningEffort } : {}),
          }
        : ctx.get?.<{ currentSelection(): ModelSelectionView }>(
            "agentDefaultModel",
          )?.currentSelection();
    if (!candidate?.provider || !candidate.model) return;
    model.select(candidate);
  } catch (err) {
    // Non-fatal: the turn will surface the Host's own diagnostic if the
    // deployment really has no default route to fall back to.
    console.error(`[dsh-wechat] seed model selection failed: ${String(err)}`);
  }
}

export async function agentSetup(agentCtx: unknown, agent?: Agent): Promise<void> {
  const ctx = agentCtx as {
    get?: <T = unknown>(name: string) => T | undefined;
    on?: (event: string, listener: (...args: unknown[]) => unknown) => void;
  };
  const live = setupAgent(agentCtx, agent);

  // Preset mount — the GUI's composeAgent equivalent. The session's recorded
  // preset (header.agentPreset, written at creation) decides its tools and
  // prompt; an absent one falls back to the roster default (`mount` with no
  // id). Without this, WeChat-created sessions lack the preset's tools
  // (pwsh, fs, web, skill, …) and prompt sections entirely.
  const presets = ctx.get?.<{
    mount(agentCtx: unknown, id?: string): Promise<unknown>;
  }>("agentPresets");
  if (presets) {
    try {
      await presets.mount(agentCtx, live?.session?.header?.agentPreset);
    } catch (err) {
      console.error(`[dsh-wechat] preset mount failed: ${String(err)}`);
    }
  }

  // Both newer host lines own per-Session model selection, but the route
  // reaches the request through two different doors, and the bridge must pick
  // by capability — not by "does sessionController exist":
  //
  // - DSH 0.2.2+ (`agent.model` present) records the choice on the Session
  //   (`model/selection`) and refuses to start a step without one — BEFORE
  //   any waterfall — then rejects an `agent/request` that disagrees with the
  //   fixed route. There the bridge may only seed the record and publish
  //   prompt variables.
  // - DSH 0.2.1 (sessionController present, no `agent.model`) has no durable
  //   accessor: a fresh session's route can only come from the `agent/request`
  //   waterfall (its emptiness check runs AFTER it), so the bridge has to keep
  //   filling it in. Dropping that listener (dsh-wechat 0.16.1) broke every
  //   WeChat-created session there with "has no provider/model".
  //
  // Both branches read the live `modelSelection` projection rather than a
  // setup-time snapshot, so a GUI switch reaches WeChat immediately.
  const controller = ctx.get?.<{ selectModel?: unknown }>("sessionController");
  const hostOwnsSelection = typeof controller?.selectModel === "function";
  const modelAccessor = (
    live as unknown as { model?: { select?: unknown } } | undefined
  )?.model;
  const hostRecordsSelection = typeof modelAccessor?.select === "function";

  // 0.2.2 refuses to start a step for a route-less Agent, before any
  // waterfall runs; a WeChat-minted session has neither AgentOptions nor a
  // recorded selection. Record one up front (no-op when the session already
  // has a route). See `seedModelSelection`.
  if (hostRecordsSelection) seedModelSelection(ctx, live);

  // Only a host that has neither a durable selection accessor nor a
  // sessionController falls back to the frozen setup-time snapshot. DSH 0.3
  // can compose no controller while `agent.model.select` still fixes the
  // step selection before `agent/request` — that host must take the
  // host-records branch below and never rewrite the request.
  if (!hostOwnsSelection && !hostRecordsSelection) {
    const logged = live?.session?.requestHeader?.()?.config;
    const defaults = ctx.get?.<{ currentSelection(): ModelSelectionView }>(
      "agentDefaultModel",
    )?.currentSelection();
    const selected: ModelSelectionView | undefined =
      logged?.provider && logged.model
        ? {
            provider: logged.provider,
            model: logged.model,
            ...(logged.reasoningEffort ? { reasoningEffort: logged.reasoningEffort } : {}),
          }
        : defaults;
    if (!selected?.provider || !selected.model) return;

    ctx.on?.("system-prompt/assemble", async (_assembly, _context, next) => {
      const assembled = (await (next as () => Promise<{
        variables?: Record<string, unknown>;
      }>)()) as { variables?: Record<string, unknown> };
      return {
        ...assembled,
        variables: {
          ...assembled.variables,
          provider: selected.provider,
          model: selected.model,
        },
      };
    });
    ctx.on?.("agent/request", async (_payload, next) => {
      const resolved = (await (next as () => Promise<Record<string, unknown>>)()) as Record<string, unknown>;
      return {
        ...resolved,
        provider: selected.provider,
        model: selected.model,
        ...(selected.reasoningEffort === undefined
          ? {}
          : { reasoningEffort: selected.reasoningEffort }),
      };
    });
    return;
  }

  const defaultModel = ctx.get?.<{ currentSelection(): ModelSelectionView }>("agentDefaultModel");
  const projections = ctx.get?.<SessionProjectionService>("sessionProjections");
  const currentSelection = (): ModelSelectionView | undefined => {
    const session = live?.session as unknown as AgentSessionLike | undefined;
    if (session && projections) {
      try {
        const projected = modelSelectionFromProjection(
          projections.snapshot(session)?.values?.["modelSelection"],
        );
        if (projected?.provider && projected.model) return projected;
      } catch {
        // Projection unavailable for this session; fall through to the log.
      }
    }
    const logged = live?.session?.requestHeader?.()?.config;
    if (logged?.provider && logged.model) {
      return {
        provider: logged.provider,
        model: logged.model,
        ...(logged.reasoningEffort ? { reasoningEffort: logged.reasoningEffort } : {}),
      };
    }
    return defaultModel?.currentSelection();
  };

  // The prompt (`{{model}}`) follows the live selection on both host lines.
  // The route follows it too on 0.2.1 (the waterfall below); on 0.2.2 the
  // Host's own step selection already owns the route and rewriting it would
  // be rejected, so the listener is not registered at all.
  let assembledSelection: ModelSelectionView | undefined;

  ctx.on?.("system-prompt/assemble", async (_assembly, _context, next) => {
    const selected = currentSelection();
    const assembled = (await (next as () => Promise<{
      variables?: Record<string, unknown>;
    }>)()) as { variables?: Record<string, unknown> };
    if (!hostRecordsSelection) assembledSelection = selected;
    if (!selected?.provider || !selected.model) return assembled;
    return {
      ...assembled,
      variables: {
        ...assembled.variables,
        provider: selected.provider,
        model: selected.model,
      },
    };
  });

  if (!hostRecordsSelection) {
    // DSH 0.2.1: no durable selection accessor exists, and its emptiness check
    // runs after this waterfall, so filling the route here is both necessary
    // and safe. The prompt snapshot keeps `{{model}}` and the request on the
    // same step (a mid-step switch lands on the next assembly).
    ctx.on?.("agent/request", async (_payload, next) => {
      const resolved = (await (next as () => Promise<Record<string, unknown>>)()) as Record<string, unknown>;
      const selected = assembledSelection ?? currentSelection();
      if (!selected?.provider || !selected.model) return resolved;
      const { reasoningEffort: _inherited, ...withoutInheritedEffort } = resolved;
      return {
        ...withoutInheritedEffort,
        provider: selected.provider,
        model: selected.model,
        ...(selected.reasoningEffort === undefined
          ? {}
          : { reasoningEffort: selected.reasoningEffort }),
      };
    });
  }
}
