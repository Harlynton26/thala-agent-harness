import { Registry } from "./Registry.js";
import { ProviderConnections } from "./Providers.js";
import { WorkflowEditor, WorkflowToolbar } from "./WorkflowEditor.js";
import { useDefinitions } from "./Definitions.js";
import { useEffect, useState } from "react";
import type { Snapshot, RoomEntry } from "../server/contracts.js";
import { createClient, type CenterClient } from "./api.js";
import { duration, label, taskState } from "./view-model.js";
import { LocalAreasView, useLocalAreasController } from "./LocalAreas.js";
import { ChangesView, useChangesController } from "./Changes.js";
import { GitView, useGitController } from "./Git.js";
import { Development, useDevelopment } from "./Development.js";
import { useAppearance, type Appearance } from "./appearance.js";
import { useRoomLayout, RoomLayout } from "./RoomLayout.js";
import { RoomMessage } from "./RoomMessage.js";
import { Identity } from "./Identity.js";
import {
  useNavigation,
  views,
  primaryViews,
  workspaceViews,
  roomViews,
  settingsViews,
  routePath,
  primaryFor,
} from "./navigation.js";
const defaultClient = createClient();
const entryLabel = (entry: RoomEntry) =>
  entry.kind === "message"
    ? entry.role === "agent"
      ? "Agent response"
      : "Task request"
    : entry.kind === "handoff"
      ? "Handoff content"
      : entry.kind === "verification"
        ? "Verification"
        : entry.kind === "human"
          ? "Human boundary"
          : "Task event";
export function App({ client = defaultClient }: { client?: CenterClient }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [connected, setConnected] = useState(false),
    [error, setError] = useState(""),
    [connection, setConnection] = useState(0);
  const [workflowId, setWorkflow] = useState("atlas-survey"),
    [selectedTask, setSelectedTask] = useState("survey");
  const [busy, setBusy] = useState(false),
    [now, setNow] = useState(Date.now());
  const [draft, setDraft] = useState(""),
    [dirty, setDirty] = useState(false),
    [note, setNote] = useState("");
  const [filter, setFilter] = useState("messages");
  const [editorOpen, setEditorOpen] = useState(false);
  const definitions = useDefinitions(client.definitions, connected, snapshot?.configuration);
  const workflowDefinitions = useDefinitions(
    client.definitions,
    connected,
    snapshot?.configuration,
  );
  const navigation = useNavigation();
  const appearance = useAppearance();
  const roomLayout = useRoomLayout();
  const local = useLocalAreasController({ client: client.local, connected });
  const changes = useChangesController({ client: client.changes, connected });
  const git = useGitController({ client: client.git, connected });
  const development = useDevelopment(client.development, connected);
  const developmentRun = development.state?.current;
  const developing =
    !!development.state?.current &&
    ["executing", "awaiting_changes", "applying", "awaiting_verification", "verifying"].includes(
      development.state.current.phase,
    );
  const view = navigation.view;
  useEffect(() => {
    const control = new AbortController();
    setConnected(false);
    void client
      .connect(control.signal, (value) => {
        if (!control.signal.aborted) {
          setSnapshot(value);
          setConnected(true);
          setError("");
          setWorkflow((current) =>
            (value.configuration?.workflows ?? value.workflows).some((item) => item.id === current)
              ? current
              : ((value.configuration?.workflows ?? value.workflows)[0]?.id ?? ""),
          );
        }
      })
      .catch((reason) => {
        if (!control.signal.aborted) {
          setConnected(false);
          setError(reason instanceof Error ? reason.message : "Local connection failed.");
        }
      });
    return () => control.abort();
  }, [client, connection]);
  const configText = snapshot?.configuration ? JSON.stringify(snapshot.configuration, null, 2) : "";
  useEffect(() => {
    if (!dirty) setDraft(configText);
  }, [configText, dirty]);
  const run = snapshot?.run,
    running = run?.status === "running";
  const activeTask = run?.events.filter((event) => event.type === "task.started").at(-1)?.taskId;
  useEffect(() => {
    if (activeTask) setSelectedTask(activeTask);
  }, [activeTask, run?.startedAt]);
  useEffect(() => {
    if (!running || !connected) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [running, connected]);
  const workflow = snapshot?.workflows.find((item) => item.id === (run?.workflowId ?? workflowId));
  const task = workflow?.tasks.find((item) => item.id === selectedTask) ?? workflow?.tasks[0];
  const result = run?.result?.results.find((item) => item.taskId === task?.id);
  const verification = result && "verification" in result ? result.verification : undefined;
  const elapsed = run
    ? running && connected
      ? Math.max(run.durationMs, now - Date.parse(run.startedAt))
      : run.durationMs
    : undefined;
  async function action(operation: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await operation();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Operation failed.");
    } finally {
      setBusy(false);
    }
  }
  const entries =
    run?.room?.filter(
      (entry) =>
        entry.kind !== "event" &&
        (filter === "all" ||
          (filter === "messages"
            ? entry.kind === "message" || entry.kind === "handoff" || entry.kind === "human"
            : entry.kind === filter)),
    ) ?? [];
  const selectedWorkflow = (snapshot?.configuration?.workflows ?? snapshot?.workflows)?.find(
    (item) => item.id === workflowId,
  );
  const requiresScopedConnection =
    selectedWorkflow?.tasks.some(
      (t) =>
        snapshot?.connections?.find(
          (c) =>
            c.id === snapshot.configuration?.agents.find((a) => a.id === t.agentId)?.connectionId,
        )?.mode === "live",
    ) ?? false;
  const executionContext = ["agent-room", "verification", "history", "logs"].includes(view);
  const workflowRunContext =
    view === "workflows" &&
    run?.workflowId === workflowId &&
    (running || (developing && developmentRun?.id === run?.id));
  const primary = primaryFor(view);
  const workspaceName = local.state?.workspaces.find(
    (item) => item.id === local.state?.workspace.id,
  )?.name;
  const needsAttention =
    run?.boundary ||
    (developmentRun &&
      ["prepared", "awaiting_changes", "awaiting_verification", "reconciliation_required"].includes(
        developmentRun.phase,
      ));
  const configurationEditor = editorOpen && (
    <section className="panel configuration-editor" id="configuration">
      <h2>Advanced configuration</h2>
      <p className="small muted">
        Validated sequential plans. Every task requires established criteria; handoffs require
        explicit contracts.
      </p>
      <label htmlFor="configuration-json">Agent and workflow configuration (JSON)</label>
      <textarea
        id="configuration-json"
        spellCheck={false}
        value={draft}
        maxLength={65536}
        onChange={(event) => {
          setDirty(true);
          setDraft(event.target.value);
        }}
      />
      <div className="controls">
        <button
          className="primary"
          disabled={!connected || running || busy || !dirty}
          onClick={() =>
            void action(async () => {
              await client.configure(JSON.parse(draft));
              setDirty(false);
            })
          }
        >
          Validate and save
        </button>
        <button
          disabled={running || busy || !dirty}
          onClick={() => {
            setDirty(false);
            setDraft(configText);
          }}
        >
          Discard edits
        </button>
        <span className="small muted">No credentials, executable paths, or permission fields.</span>
      </div>
    </section>
  );
  return (
    <div className={`shell area-${primary} route-${view}`}>
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          navigation.main.current?.focus();
        }}
      >
        Skip to content
      </a>
      <aside className="navigation-rail">
        <a
          className="brand"
          href="#/workflows"
          aria-label="THALA"
          onClick={(event) => navigation.navigate(event, "workflows")}
        >
          <Identity />
        </a>
        <nav className="app-navigation" aria-label="Navigation">
          {primaryViews.map((id) => (
            <a
              key={id}
              href={`#/${routePath(id)}`}
              aria-current={primary === id ? "page" : undefined}
              onClick={(event) => navigation.navigate(event, id)}
            >
              <span>{views.find((item) => item.id === id)!.label}</span>
            </a>
          ))}
        </nav>
      </aside>
      <header className="app-header">
        <div className="workspace-context">
          <span>Workspace</span>
          <strong title={local.state?.workspace.path ?? undefined}>
            {workspaceName ?? "No workspace selected"}
          </strong>
        </div>
        {running && view !== "workflows" && (
          <button disabled={!connected || busy} onClick={() => void action(() => client.cancel())}>
            Cancel run
          </button>
        )}
        {!running && developing && development.state?.current && (
          <button
            disabled={
              !connected || development.busy || development.state.current.phase === "applying"
            }
            onClick={() =>
              void development.action(() =>
                client.development!.cancel(
                  development.state!.current!.id,
                  development.state!.current!.digest,
                ),
              )
            }
          >
            Cancel development
          </button>
        )}
      </header>
      <main
        id="main"
        tabIndex={-1}
        ref={navigation.main}
        onScroll={navigation.rememberScroll}
        aria-label={`${views.find((item) => item.id === view)!.label} view`}
      >
        <div className="page-heading">
          <h1>
            {primary === "settings" ? "Settings" : views.find((item) => item.id === view)!.label}
          </h1>
          {primary === "workspace" && (
            <span className="context-path">
              {local.state?.workspace.path ?? "No project connected"}
            </span>
          )}
        </div>
        {primary === "workspace" && (
          <nav className="secondary-navigation" aria-label="Workspace views">
            {workspaceViews.map((id) => (
              <a
                key={id}
                href={`#/${routePath(id)}`}
                aria-current={view === id ? "page" : undefined}
                onClick={(event) => navigation.navigate(event, id)}
              >
                {id === "workspace" ? "Files" : views.find((item) => item.id === id)!.label}
              </a>
            ))}
          </nav>
        )}
        {primary === "agent-room" && (
          <nav className="secondary-navigation" aria-label="Agent Room views">
            {roomViews.map((id) => (
              <a
                key={id}
                href={`#/${routePath(id)}`}
                aria-current={view === id ? "page" : undefined}
                onClick={(event) => navigation.navigate(event, id)}
              >
                {id === "agent-room"
                  ? "Conversation"
                  : id === "logs"
                    ? "Logs"
                    : views.find((item) => item.id === id)!.label}
              </a>
            ))}
          </nav>
        )}
        {primary === "settings" && (
          <nav className="secondary-navigation" aria-label="Settings views">
            {settingsViews.map((id) => (
              <a
                key={id}
                href={`#/${routePath(id)}`}
                aria-current={view === id ? "page" : undefined}
                onClick={(event) => navigation.navigate(event, id)}
              >
                {id === "settings" ? "Appearance" : views.find((item) => item.id === id)!.label}
              </a>
            ))}
          </nav>
        )}
        {view === "workflows" && (
          <>
            <WorkflowToolbar
              state={workflowDefinitions}
              workflows={snapshot?.configuration?.workflows ?? snapshot?.workflows ?? []}
              workflowId={workflowId}
              onSelect={setWorkflow}
              locked={running || developing || busy}
              onAdvanced={() => setEditorOpen(!editorOpen)}
              advancedOpen={editorOpen}
            >
              <button
                className="primary"
                disabled={
                  !connected ||
                  running ||
                  developing ||
                  busy ||
                  snapshot?.configurationReviewNeeded ||
                  requiresScopedConnection
                }
                onClick={() => void action(() => client.start(workflowId))}
              >
                Run workflow
              </button>
              <button
                disabled={!connected || !running || busy}
                onClick={() => void action(() => client.cancel())}
              >
                Cancel run
              </button>
            </WorkflowToolbar>
            {configurationEditor}
            <WorkflowEditor
              state={workflowDefinitions}
              configuration={snapshot?.configuration}
              locked={running || developing || busy}
            />
          </>
        )}
        {run && (executionContext || workflowRunContext) && (
          <div className="run-context" aria-label="Selected run">
            <span className="run-mode">
              {run.mode === "live" ? "LIVE EXECUTION" : "OFFLINE SIMULATION"}
            </span>
            <span role="status">
              {run && developmentRun && developmentRun.id === run.id
                ? label(developmentRun.phase)
                : label(run.status)}
            </span>
            <span>{duration(elapsed)}</span>
          </div>
        )}
        {needsAttention && (executionContext || view === "workflows") && (
          <div className="attention-strip" role="status">
            {run?.boundary
              ? "A task is waiting for human review."
              : `Development requires attention: ${label(developmentRun!.phase)}.`}
            <a
              href={run?.boundary ? "#/agent-room" : "#/workflows"}
              onClick={(event) =>
                navigation.navigate(event, run?.boundary ? "agent-room" : "workflows")
              }
            >
              Review pending approval →
            </a>
          </div>
        )}
        {executionContext && run?.result?.status === "failed" && view !== "verification" && (
          <div className="attention-strip failure">
            Run failed.{" "}
            <a
              href="#/agent-room/verification"
              onClick={(event) => navigation.navigate(event, "verification")}
            >
              Inspect criteria and evidence →
            </a>
          </div>
        )}
        {error && (
          <div className="error-banner" role="alert">
            {error}
            {!connected && (
              <button
                onClick={() => {
                  setError("");
                  setConnection((value) => value + 1);
                }}
              >
                Reconnect
              </button>
            )}
          </div>
        )}
        {snapshot?.configurationReviewNeeded && (
          <p className="error-banner">Recovered configuration requires review before execution.</p>
        )}
        {view === "workflows" && (
          <section className="panel workflow" aria-label="Workflow controls">
            <h2>Execution plan</h2>
            {requiresScopedConnection && (
              <p className="notice">
                This workflow uses a live connection. Prepare configured development below and
                review its scope before starting. Run workflow is for offline simulation.
              </p>
            )}
            <p className="small muted">
              Sequential tasks · 120s run budget · default 6s per task · declared review boundaries
              may use up to 60s
            </p>
            {selectedWorkflow?.description && (
              <p className="objective">{selectedWorkflow.description}</p>
            )}
            <h3>Task sequence</h3>
            <ol className="task-sequence">
              {(snapshot?.configuration?.workflows ?? snapshot?.workflows)
                ?.find((item) => item.id === workflowId)
                ?.tasks.map((item) => (
                  <li key={item.id}>
                    <strong>{item.id}</strong> · {item.agentId}
                    <p>{item.instruction}</p>
                    <details>
                      <summary>Acceptance criteria · {item.acceptanceCriteria.length}</summary>
                      {item.acceptanceCriteria.map((criterion) => (
                        <div className="plan-criterion" key={criterion.id}>
                          <strong>{criterion.description}</strong>
                          <code>{criterion.verifierId}</code>
                          <pre>{criterion.expected}</pre>
                        </div>
                      ))}
                    </details>
                  </li>
                ))}
            </ol>
          </section>
        )}
        {view === "workflows" && (
          <p>
            <a href="#/agent-room/agents" onClick={(event) => navigation.navigate(event, "agents")}>
              Manage agent definitions
            </a>
          </p>
        )}
        {view === "workflows" && (
          <Development
            controller={development}
            workflowId={workflowId}
            tasks={
              (snapshot?.configuration?.workflows ?? snapshot?.workflows)?.find(
                (item) => item.id === workflowId,
              )?.tasks ?? []
            }
          />
        )}
        {view === "verification" && (!run || developmentRun?.id === run.id) && (
          <Development
            controller={development}
            workflowId={workflowId}
            tasks={[]}
            verificationOnly
          />
        )}
        {view === "agents" && (
          <Registry
            state={definitions}
            configuration={snapshot?.configuration}
            connections={snapshot?.connections ?? []}
            locked={running || developing || busy}
          />
        )}
        {view === "agent-room" && (
          <RoomLayout
            layout={roomLayout}
            participants={
              <ul className="participant-list">
                {snapshot?.agents
                  .filter(
                    (agent) => !run || workflow?.tasks.some((item) => item.agentId === agent.id),
                  )
                  .map((agent) => (
                    <li key={agent.id}>
                      <strong>{agent.name}</strong>
                      <span>{agent.role}</span>
                    </li>
                  ))}
              </ul>
            }
            details={
              run ? (
                <>
                  <dl className="run-facts">
                    <dt>Run identifier</dt>
                    <dd>
                      <code>{run.id ?? "Not supplied"}</code>
                    </dd>
                    <dt>Workflow</dt>
                    <dd>{workflow?.name ?? run.workflowId}</dd>
                  </dl>
                  <h3>Tasks</h3>
                  <ol className="run-task-list">
                    {workflow?.tasks.map((item) => (
                      <li key={item.id}>
                        <a
                          href="#/agent-room/verification"
                          onClick={(event) => {
                            setSelectedTask(item.id);
                            navigation.navigate(event, "verification");
                          }}
                        >
                          {item.id}
                        </a>
                        <span>
                          {snapshot ? label(taskState(snapshot, item.id)) : "Unavailable"}
                        </span>
                      </li>
                    ))}
                  </ol>
                </>
              ) : (
                <p>No run selected.</p>
              )
            }
          >
            {run?.boundary && (
              <section className="panel boundary" aria-label="Human intervention">
                <h2>Human review: {run.boundary.taskId}</h2>
                <p>
                  The task has not been dispatched. Continue with the existing criteria or cancel
                  the run. A note does not change instructions or verification.
                </p>
                <label>
                  Continuation note (optional)
                  <input
                    value={note}
                    maxLength={256}
                    onChange={(event) => setNote(event.target.value)}
                  />
                </label>
                <button
                  className="primary"
                  disabled={!connected || busy || !running}
                  onClick={() =>
                    void action(() => client.intervene(run.id!, run.boundary!.id, note))
                  }
                >
                  Continue task
                </button>
              </section>
            )}
            <section className="panel room" aria-label="Conversation">
              <div className="section-heading">
                <h2>Recorded messages</h2>
                <label className="filter">
                  Show
                  <select
                    aria-label="Conversation filter"
                    value={filter}
                    onChange={(event) => setFilter(event.target.value)}
                  >
                    <option value="all">Messages and verification</option>
                    <option value="messages">Messages and handoffs</option>
                    <option value="verification">Verification</option>
                  </select>
                </label>
              </div>
              {run?.recovered && (
                <p className="notice">
                  Recovered from durable local history. No execution was resumed.
                </p>
              )}

              <div role="log" aria-label="Agent Room entries" aria-live="off" tabIndex={0}>
                <ol className="entries">
                  {entries.map((entry) => (
                    <li
                      key={entry.sequence}
                      data-sequence={entry.sequence}
                      className={`entry ${entry.kind}`}
                    >
                      <div className="entry-heading">
                        <span className="sequence">{String(entry.sequence).padStart(2, "0")}</span>
                        <strong>{entryLabel(entry)}</strong>
                        <span>{entry.agentId ?? entry.taskId ?? "engine"}</span>
                        <time dateTime={entry.timestamp}>{entry.timestamp.slice(11, 19)}</time>
                        {entry.redacted && <span className="badge">Redacted</span>}
                      </div>
                      <RoomMessage entry={entry} />
                      {entry.detail !== undefined && (
                        <details>
                          <summary>Recorded details</summary>
                          <pre>{JSON.stringify(entry.detail, null, 2)}</pre>
                        </details>
                      )}
                    </li>
                  ))}
                </ol>
                {!entries.length && (
                  <p className="empty">
                    {run?.room?.length
                      ? "No entries match this filter."
                      : "No exchanged messages yet. Run a workflow to begin."}
                  </p>
                )}
              </div>
            </section>
          </RoomLayout>
        )}
        {view === "verification" && (
          <section className="panel" id="verification">
            <h2>Task acceptance</h2>
            <label>
              Task
              <select
                aria-label="Verification task"
                value={task?.id ?? ""}
                onChange={(event) => setSelectedTask(event.target.value)}
              >
                {workflow?.tasks.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.id}
                  </option>
                ))}
              </select>
            </label>
            {task?.acceptanceCriteria.map((criterion) => {
              const report = verification?.criteria.find(
                (item) => item.criterionId === criterion.id,
              );
              return (
                <div className="criterion" key={criterion.id}>
                  <h3>{criterion.description}</h3>
                  <p className="small">
                    <code>{criterion.verifierId}</code> ·{" "}
                    {criterion.referenceId ?? "Reference not established"}
                  </p>
                  <span className="small muted">Expected</span>
                  <pre>{criterion.expected}</pre>
                  <span className="small muted">Observed candidate</span>
                  <pre>
                    {result && "output" in result ? result.output : "No settled candidate yet"}
                  </pre>
                  {report ? (
                    <div className={`verdict ${report.status}`}>
                      <strong>
                        {report.status === "passed"
                          ? "Criterion passed"
                          : report.status === "review_required"
                            ? "Human review required"
                            : `Criterion ${report.status}`}
                      </strong>
                      <p>{report.reason}</p>
                      {report.evidence.map((evidence, index) => (
                        <details key={index}>
                          <summary>{evidence.description}</summary>
                          <p>Expected: {evidence.expected}</p>
                          <p>Actual: {evidence.actual}</p>
                        </details>
                      ))}
                      {report.provenance && (
                        <details>
                          <summary>Evidence provenance</summary>
                          <pre>{JSON.stringify(report.provenance, null, 2)}</pre>
                        </details>
                      )}
                    </div>
                  ) : (
                    <p className="muted small">
                      {result
                        ? `No verification report: task ${result.status}.`
                        : "Verification appears after the run settles."}
                    </p>
                  )}
                </div>
              );
            })}
            {result?.status === "failed" && <p className="error-banner">{result.error}</p>}
            {result && "reason" in result && (
              <p>
                {result.reason}
                {"stage" in result && (
                  <>
                    {" "}
                    · Stage: {result.stage} · Scope: {result.scope}
                  </>
                )}
              </p>
            )}
            {run?.error && (
              <p role="alert" className="error-banner">
                {run.error}
              </p>
            )}
          </section>
        )}
        {view === "history" && (
          <>
            <section className="panel" id="history">
              <h2>Saved executions</h2>
              <label>
                Saved run
                <select
                  aria-label="Saved run"
                  value={run?.id ?? ""}
                  disabled={!connected || running || busy}
                  onChange={(event) => {
                    if (event.target.value) void action(() => client.select(event.target.value));
                  }}
                >
                  <option value="">Select a run</option>
                  {snapshot?.history?.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.workflowId} · {label(item.status)} · {item.startedAt.slice(11, 19)}
                    </option>
                  ))}
                </select>
              </label>
              <p className="small muted">
                Latest 20 runs. Stored locally; interrupted work is never resumed automatically.
              </p>
            </section>
          </>
        )}
        {view === "logs" && (
          <section className="panel event-ledger">
            <h2>Execution events</h2>
            <ol className="entries">
              {run?.events.map((event, index) => (
                <li className="entry" key={index}>
                  <pre>{JSON.stringify(event, null, 2)}</pre>
                </li>
              ))}
            </ol>
            {!run?.events.length && <p>No execution events recorded.</p>}
          </section>
        )}
        {view === "settings" && (
          <>
            <section className="panel">
              <h2>Appearance</h2>
              <label>
                Appearance preference
                <select
                  value={appearance.appearance}
                  onChange={(event) => appearance.choose(event.target.value as Appearance)}
                >
                  <option value="system">System</option>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                </select>
              </label>
              {appearance.error && (
                <p role="alert" className="notice">
                  {appearance.error}
                </p>
              )}
              <p className="small muted">
                Light uses Sea Glass (the first-use default); Dark uses Obsidian. System follows
                your device. Reduced motion follows your operating-system preference.
              </p>
            </section>
          </>
        )}

        {view === "settings-providers" && (
          <ProviderConnections connections={snapshot?.connections ?? []} />
        )}
        {view === "settings-permissions" && (
          <>
            <section className="panel">
              <h2>Local engine</h2>
              <p>{connected ? "Engine connected" : "Engine disconnected"}</p>
            </section>
            <section className="panel host-settings">
              <h2>Permissions and Execution</h2>
              <dl>
                <dt>Approved directories</dt>
                <dd>
                  {local.state?.workspaces.length
                    ? local.state.workspaces.map((item) => (
                        <p key={item.id}>
                          <strong>{item.name}</strong>
                          <br />
                          <code>{item.path}</code>
                        </p>
                      ))
                    : "No approved directories supplied by the host."}
                </dd>
                <dt>Project checks</dt>
                <dd>
                  {development.state?.checks.length
                    ? development.state.checks.map((item) => item.name).join(", ")
                    : "Unconfigured. The host must install an exact functional-check preset in .state/development-host.json, then restart THALA."}
                </dd>
                <dt>Execution limits</dt>
                <dd>
                  Development: at most 16 requests, 300s per run and 60s per task; narrower host
                  limits still apply. Review the exact limits in Workflows.
                </dd>
                <dt>Permission changes</dt>
                <dd>
                  Host-managed files only. This interface cannot grant directories, commands,
                  credentials or provider access.
                </dd>
              </dl>
            </section>
          </>
        )}
        {(view === "workspace" || view === "preview") && (
          <LocalAreasView controller={local} area={view} />
        )}
        {view === "changes" && (
          <>
            {developmentRun?.proposal && (
              <Development
                controller={development}
                workflowId={workflowId}
                tasks={[]}
                proposalOnly
              />
            )}
            <ChangesView
              controller={changes}
              omitProposalId={developmentRun?.proposal?.proposal.id}
            />
          </>
        )}
        {view === "git" && <GitView controller={git} />}
      </main>
    </div>
  );
}
