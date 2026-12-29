import type { DefinitionBundle, DefinitionList, DefinitionPreview } from "../server/definitions.js";
import type { DevelopmentRequest, DevelopmentStatus } from "../server/development-contracts.js";
import type { Snapshot, WorkflowId } from "../server/contracts.js";
import type { LocalStatus, WorkspaceFile, WorkspaceListing } from "../server/local-contracts.js";
import type { ChangeView, GitInspection } from "../server/change-contracts.js";
import type { GitActionView, GitState } from "../server/git-contracts.js";
export interface GitClient {
  state(): Promise<GitState>;
  actions(): Promise<GitActionView[]>;
  prepare(
    kind: "stage" | "commit" | "push",
    data: { fingerprint: string; paths?: string[]; message?: string; remote?: string },
  ): Promise<GitActionView>;
  approve(id: string, digest: string): Promise<GitActionView>;
}
export interface ChangesClient {
  list(): Promise<ChangeView[]>;
  offline(): Promise<ChangeView>;
  apply(id: string, digest: string, paths: string[]): Promise<ChangeView>;
  gitStatus(): Promise<GitInspection>;
  gitDiff(path: string): Promise<GitInspection>;
}
export interface LocalClient {
  status(): Promise<LocalStatus>;
  connectWorkspace(id: string): Promise<LocalStatus>;
  disconnectWorkspace(): Promise<LocalStatus>;
  list(path: string): Promise<WorkspaceListing>;
  read(path: string): Promise<WorkspaceFile>;
  connectPreview(id: string): Promise<LocalStatus>;
  disconnectPreview(): Promise<LocalStatus>;
  checkPreview(): Promise<LocalStatus>;
}
export interface DevelopmentClient {
  status(): Promise<DevelopmentStatus>;
  prepare(request: DevelopmentRequest): Promise<DevelopmentStatus>;
  start(id: string, digest: string, liveApproval: boolean): Promise<DevelopmentStatus>;
  apply(id: string, digest: string, proposalDigest: string): Promise<DevelopmentStatus>;
  review(id: string, digest: string): Promise<DevelopmentStatus>;
  verify(id: string, digest: string, reviewDigest: string): Promise<DevelopmentStatus>;
  cancel(id: string, digest: string): Promise<DevelopmentStatus>;
  select(id: string): Promise<DevelopmentStatus>;
}
export interface DefinitionsClient {
  list(): Promise<DefinitionList>;
  preview(text: string, mode: "store" | "activate"): Promise<DefinitionPreview>;
  save(text: string, digest: string): Promise<DefinitionList>;
  activate(text: string, digest: string, reviewed: boolean): Promise<DefinitionList>;
  export(id: string, version: string): Promise<DefinitionBundle>;
}
export interface CenterClient {
  readonly definitions?: DefinitionsClient;
  connect(signal: AbortSignal, snapshot: (value: Snapshot) => void): Promise<void>;
  start(workflow: WorkflowId): Promise<void>;
  cancel(): Promise<void>;
  configure(configuration: unknown): Promise<void>;
  intervene(roomId: string, boundaryId: string, note: string): Promise<void>;
  select(id: string): Promise<void>;
  readonly development?: DevelopmentClient;
  readonly local?: LocalClient;
  readonly changes?: ChangesClient;
  readonly git?: GitClient;
}
export function parseSnapshot(value: unknown): Snapshot {
  if (
    !value ||
    typeof value !== "object" ||
    !("agents" in value) ||
    !Array.isArray(value.agents) ||
    !("workflows" in value) ||
    !Array.isArray(value.workflows) ||
    !("run" in value)
  )
    throw new Error("Invalid local engine snapshot");
  const snapshot = value as Snapshot;
  if (
    snapshot.agents.length > 8 ||
    snapshot.workflows.length > 8 ||
    snapshot.agents.some(
      (agent) =>
        !agent ||
        typeof agent.id !== "string" ||
        typeof agent.name !== "string" ||
        typeof agent.role !== "string",
    ) ||
    snapshot.workflows.some(
      (workflow) =>
        !workflow ||
        typeof workflow.id !== "string" ||
        typeof workflow.name !== "string" ||
        !Array.isArray(workflow.tasks) ||
        workflow.tasks.length > 8,
    )
  )
    throw new Error("Invalid local configuration snapshot");
  const run = snapshot.run;
  if (run !== null) {
    if (
      !run ||
      typeof run.workflowId !== "string" ||
      !["running", "succeeded", "failed", "cancelled", "timed_out", "error"].includes(run.status) ||
      !Array.isArray(run.events) ||
      run.events.length > 128 ||
      typeof run.durationMs !== "number" ||
      !Number.isFinite(run.durationMs) ||
      run.durationMs < 0 ||
      typeof run.startedAt !== "string" ||
      !run.taskDurations ||
      typeof run.taskDurations !== "object"
    )
      throw new Error("Invalid local run snapshot");
    if (
      run.room !== undefined &&
      (!Array.isArray(run.room) ||
        run.room.length > 192 ||
        run.room.some(
          (entry, index) =>
            !entry ||
            entry.sequence !== index + 1 ||
            typeof entry.text !== "string" ||
            typeof entry.timestamp !== "string" ||
            typeof entry.redacted !== "boolean" ||
            !["message", "event", "handoff", "verification", "human"].includes(entry.kind) ||
            !["human", "agent", "engine"].includes(entry.role),
        ))
    )
      throw new Error("Invalid or unordered room history");
    if (
      run.boundary &&
      (run.status !== "running" ||
        typeof run.id !== "string" ||
        typeof run.boundary.id !== "string" ||
        typeof run.boundary.taskId !== "string")
    )
      throw new Error("Invalid human boundary");
  }
  return snapshot;
}
/** Fetch streaming allows a header token; credentials never enter a URL or localStorage. */
export function createClient(): CenterClient {
  let token = "";
  async function post(path: string, body: object): Promise<void> {
    const response = await fetch(path, {
      method: "POST",
      credentials: "omit",
      headers: { "content-type": "application/json", "x-thala-token": token },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok)
      throw new Error(
        response.status === 409
          ? "The workflow state changed. Check the event stream and try again."
          : "The local server rejected this operation.",
      );
  }
  async function local<T>(path: string, body: object, timeout = 5000): Promise<T> {
    const response = await fetch(path, {
      method: "POST",
      credentials: "omit",
      headers: { "content-type": "application/json", "x-thala-token": token },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok)
      throw new Error(
        "Local access rejected or unavailable. Check the host approvals and connection.",
      );
    return (await response.json()) as T;
  }
  return {
    definitions: {
      list: () => local("/api/definitions/list", {}),
      preview: (text, mode) => local("/api/definitions/preview", { text, mode }),
      save: (text, digest) => local("/api/definitions/save", { text, digest }),
      activate: (text, digest, reviewed) =>
        local("/api/definitions/activate", { text, digest, reviewed }),
      export: (id, version) => local("/api/definitions/export", { id, version }),
    },
    development: {
      status: () => local("/api/development/status", {}),
      prepare: (request) => local("/api/development/prepare", { request }),
      start: (id, digest, liveApproval) =>
        local("/api/development/start", { id, digest, liveApproval }),
      apply: (id, digest, proposalDigest) =>
        local("/api/development/apply", { id, digest, proposalDigest }),
      review: (id, digest) => local("/api/development/review", { id, digest }),
      verify: (id, digest, reviewDigest) =>
        local("/api/development/verify", { id, digest, reviewDigest }),
      cancel: (id, digest) => local("/api/development/cancel", { id, digest }),
      select: (id) => local("/api/development/select", { id }),
    },
    git: {
      state: () => local("/api/repository/state", {}, 20000),
      actions: () => local("/api/repository/actions", {}),
      prepare: (kind, data) => local("/api/repository/prepare", { kind, data }, 20000),
      approve: (id, digest) => local("/api/repository/approve", { id, digest }, 65000),
    },
    changes: {
      list: () => local("/api/changes/list", {}),
      offline: () => local("/api/changes/offline", {}),
      apply: (id, digest, paths) => local("/api/changes/apply", { id, digest, paths }),
      gitStatus: () => local("/api/git/status", {}),
      gitDiff: (path) => local("/api/git/diff", { path }),
    },
    local: {
      status: () => local("/api/local/status", {}),
      connectWorkspace: (id) => local("/api/workspace/connect", { id }),
      disconnectWorkspace: () => local("/api/workspace/disconnect", {}),
      list: (path) => local("/api/workspace/list", { path }),
      read: (path) => local("/api/workspace/read", { path }),
      connectPreview: (id) => local("/api/preview/connect", { id }),
      disconnectPreview: () => local("/api/preview/disconnect", {}),
      checkPreview: () => local("/api/preview/check", {}),
    },
    async connect(signal, receive) {
      const control = new AbortController();
      const abort = () => control.abort(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
      const arm = (ms: number) => {
        clearTimeout(timer);
        timer = setTimeout(
          () =>
            control.abort(
              new Error("Local connection stalled. Reconnect to refresh the engine state."),
            ),
          ms,
        );
      };
      // Native fetch observes abort; this guard also bounds non-cooperative test transports.
      const wait = <T>(pending: Promise<T>): Promise<T> =>
        new Promise((resolve, reject) => {
          const stopped = () => {
            control.signal.removeEventListener("abort", stopped);
            reject(control.signal.reason);
          };
          control.signal.addEventListener("abort", stopped, { once: true });
          if (control.signal.aborted) stopped();
          pending.then(
            (value) => {
              control.signal.removeEventListener("abort", stopped);
              resolve(value);
            },
            (reason) => {
              control.signal.removeEventListener("abort", stopped);
              reject(reason);
            },
          );
        });
      try {
        arm(5000);
        const session = await wait(
          fetch("/api/session", { signal: control.signal, credentials: "omit", cache: "no-store" }),
        );
        if (!session.ok) throw new Error("Local session unavailable.");
        const body: unknown = await wait(session.json());
        if (
          !body ||
          typeof body !== "object" ||
          !("token" in body) ||
          typeof body.token !== "string" ||
          !("snapshot" in body)
        )
          throw new Error("Invalid local session.");
        control.signal.throwIfAborted();
        token = body.token;
        parseSnapshot(body.snapshot); // Session availability is not stream readiness.
        const response = await wait(
          fetch("/api/events", {
            signal: control.signal,
            credentials: "omit",
            headers: { "x-thala-token": token },
            cache: "no-store",
          }),
        );
        if (
          !response.ok ||
          !response.body ||
          !response.headers.get("content-type")?.startsWith("text/event-stream")
        )
          throw new Error("Event stream unavailable.");
        reader = response.body.getReader();
        const decoder = new TextDecoder("utf-8", { fatal: true });
        let buffer = "";
        let ready = false;
        while (true) {
          const chunk = await wait(reader.read());
          if (chunk.done)
            throw new Error("Event stream disconnected. Reconnect to refresh the engine state.");
          // Before the initial snapshot, heartbeats cannot extend handshake readiness.
          if (ready) arm(45000); // Server heartbeat is 20s; allow normal scheduling jitter.
          buffer += decoder.decode(chunk.value, { stream: true });
          let boundary: number;
          while ((boundary = buffer.indexOf("\n\n")) >= 0) {
            if (boundary > 524288) throw new Error("Event stream exceeded its limit.");
            const frame = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            if (!frame.startsWith("event: snapshot\ndata: ")) continue;
            receive(parseSnapshot(JSON.parse(frame.slice("event: snapshot\ndata: ".length))));
            ready = true;
            arm(45000);
          }
          if (buffer.length > 524288) throw new Error("Event stream exceeded its limit.");
        }
      } catch (error) {
        if (control.signal.aborted) throw control.signal.reason;
        if (error instanceof TypeError)
          throw new Error("Local engine unreachable. Start npm run center, then reconnect.");
        throw error;
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", abort);
        control.abort();
        if (reader) {
          void reader.cancel().catch(() => {});
          try {
            reader.releaseLock();
          } catch {
            /* Pending native read is being aborted. */
          }
        }
      }
    },
    start: (workflow) => post("/api/runs", { workflow }),
    cancel: () => post("/api/runs/current/cancel", {}),
    configure: (configuration) => post("/api/configuration", { configuration }),
    intervene: (roomId, boundaryId, note) =>
      post("/api/runs/current/continue", { roomId, boundaryId, note }),
    select: (id) => post("/api/history/select", { id }),
  };
}
