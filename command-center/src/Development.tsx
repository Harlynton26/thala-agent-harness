import { useEffect, useRef, useState } from "react";
import type { DevelopmentClient } from "./api.js";
import { duration, label } from "./view-model.js";
import type { FunctionalEvidence, DevelopmentStatus } from "../server/development-contracts.js";
import { readableDiff } from "./Changes.js";
export function useDevelopment(client: DevelopmentClient | undefined, connected: boolean) {
  const [state, setState] = useState<DevelopmentStatus | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [source, setSource] = useState(""),
    [checkId, setCheck] = useState(""),
    [proposalTask, setProposal] = useState(""),
    [reviewTask, setReviewTask] = useState("");
  const [requests, setRequests] = useState(4),
    [tokens, setTokens] = useState(1024),
    [runMs, setRunMs] = useState(120000),
    [taskMs, setTaskMs] = useState(60000);
  const [approved, setApproved] = useState(""),
    [changeApproval, setChangeApproval] = useState(""),
    [executionApproval, setExecutionApproval] = useState("");
  const generation = useRef(0),
    requestSequence = useRef(0),
    actionActive = useRef(false);
  const install = (value: DevelopmentStatus) => {
    setState(value);
    setCheck((current) =>
      current === "" || value.checks.some((item) => item.id === current) ? current : "",
    );
  };
  useEffect(() => {
    const version = ++generation.current;
    requestSequence.current++;
    actionActive.current = false;
    setBusy(false);
    setApproved("");
    setChangeApproval("");
    setExecutionApproval("");
    if (!client || !connected) {
      setState(null);
      return;
    }
    let active = false;
    const refresh = async () => {
      if (active || actionActive.current) return;
      active = true;
      const requestId = ++requestSequence.current;
      try {
        const value = await client.status();
        if (generation.current === version && requestSequence.current === requestId) {
          install(value);
        }
      } catch {
        if (generation.current === version && requestSequence.current === requestId)
          setError("Development service unavailable. No work has been started.");
      } finally {
        active = false;
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 2000);
    return () => {
      clearInterval(timer);
      generation.current++;
    };
  }, [client, connected]);
  async function action(operation: () => Promise<DevelopmentStatus>) {
    if (busy || actionActive.current) return;
    actionActive.current = true;
    requestSequence.current++;
    const version = generation.current;
    setBusy(true);
    setError("");
    try {
      const value = await operation();
      if (version === generation.current) install(value);
    } catch {
      if (version === generation.current)
        setError(
          "Action rejected or uncertain. Refresh history and review the exact scope; do not repeat an ambiguous action.",
        );
    } finally {
      if (version === generation.current) {
        actionActive.current = false;
        setBusy(false);
      }
    }
  }
  return {
    client,
    connected,
    state,
    error,
    busy,
    source,
    setSource,
    checkId,
    setCheck,
    proposalTask,
    setProposal,
    reviewTask,
    setReviewTask,
    requests,
    setRequests,
    tokens,
    setTokens,
    runMs,
    setRunMs,
    taskMs,
    setTaskMs,
    approved,
    setApproved,
    changeApproval,
    setChangeApproval,
    executionApproval,
    setExecutionApproval,
    action,
  };
}
export function Development({
  controller: c,
  workflowId,
  tasks,
  verificationOnly = false,
  proposalOnly = false,
}: {
  controller: ReturnType<typeof useDevelopment>;
  workflowId: string;
  tasks: readonly { id: string }[];
  verificationOnly?: boolean;
  proposalOnly?: boolean;
}) {
  const run = c.state?.current,
    disabled = c.busy || !c.connected || !c.client;
  if (verificationOnly)
    return (
      <section className="panel development-verification">
        <h2>Project functional verification</h2>
        {run ? (
          <>
            <p>
              Development: <strong>{label(run.phase)}</strong> · {run.mode}
              {run.failureStage && <> · Stage: {run.failureStage}</>}
            </p>
            <p className="small">
              Project: {run.workspacePath} · Scope {run.digest}
            </p>
            {run.evidence ? (
              <FunctionalReceipt evidence={run.evidence} />
            ) : (
              <p>
                No functional receipt. Agent candidate verification does not establish project
                completion.
              </p>
            )}
          </>
        ) : (
          <p>No development run selected.</p>
        )}
      </section>
    );
  return (
    <section className="panel development" aria-label="Agent-assisted development">
      <h2>{proposalOnly ? "Development proposal" : "Agent-assisted development"}</h2>
      {!proposalOnly && (
        <p className="muted">
          Agents return proposals. File application, project checks and pushing each require
          separate human approval. CLI agents stay read-only.
        </p>
      )}
      {c.error && (
        <p role="alert" className="error-banner">
          {c.error}
        </p>
      )}
      {!proposalOnly && (
        <>
          <div className="controls">
            <label>
              Development history
              <select
                disabled={disabled}
                value={run?.id ?? ""}
                onChange={(event) => {
                  if (event.target.value) void c.action(() => c.client!.select(event.target.value));
                }}
              >
                <option value="">Select a scope</option>
                {c.state?.history.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.workspaceId} · {item.phase} · {item.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
            <button
              disabled={disabled || !run}
              onClick={() => void c.action(() => c.client!.status())}
            >
              Refresh development
            </button>
          </div>
          <div className="development-form">
            <label>
              Source paths (one relative path per line)
              <textarea
                value={c.source}
                maxLength={4096}
                onChange={(event) => c.setSource(event.target.value)}
              />
            </label>
            <label>
              Host functional check
              <select value={c.checkId} onChange={(event) => c.setCheck(event.target.value)}>
                <option value="">Proposal generation only (no project execution)</option>
                {c.state?.checks.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Proposal task
              <select
                value={c.proposalTask}
                onChange={(event) => c.setProposal(event.target.value)}
              >
                <option value="">Choose a task</option>
                {tasks.map((item) => (
                  <option key={item.id}>{item.id}</option>
                ))}
              </select>
            </label>
            <label>
              Review task
              <select
                value={c.reviewTask}
                onChange={(event) => c.setReviewTask(event.target.value)}
              >
                <option value="">Choose a later task with an explicit handoff</option>
                {tasks.map((item) => (
                  <option key={item.id}>{item.id}</option>
                ))}
              </select>
            </label>
          </div>
          <details className="execution-limits">
            <summary>Request limits and deadlines</summary>
            <div className="development-form">
              <label>
                Maximum live requests
                <input
                  type="number"
                  min={1}
                  max={16}
                  value={c.requests}
                  onChange={(event) => c.setRequests(Number(event.target.value))}
                />
              </label>
              <label>
                API output tokens per request
                <input
                  type="number"
                  min={1}
                  max={16384}
                  value={c.tokens}
                  onChange={(event) => c.setTokens(Number(event.target.value))}
                />
              </label>
              <label>
                Run deadline (ms)
                <input
                  type="number"
                  min={1}
                  max={300000}
                  value={c.runMs}
                  onChange={(event) => c.setRunMs(Number(event.target.value))}
                />
              </label>
              <label>
                Task deadline (ms)
                <input
                  type="number"
                  min={1}
                  max={60000}
                  value={c.taskMs}
                  onChange={(event) => c.setTaskMs(Number(event.target.value))}
                />
              </label>
            </div>
          </details>
          <div className="controls">
            {[true, false].map((offline) => (
              <button
                key={String(offline)}
                disabled={
                  disabled ||
                  (!!run && ["executing", "applying", "verifying"].includes(run.phase)) ||
                  (!offline && (!c.proposalTask || !c.reviewTask))
                }
                onClick={() => {
                  c.setApproved("");
                  c.setChangeApproval("");
                  c.setExecutionApproval("");
                  void c.action(() =>
                    c.client!.prepare({
                      workflowId: offline ? "offline-development" : workflowId,
                      proposalTaskId: offline ? "develop" : c.proposalTask,
                      reviewTaskId: offline ? "review" : c.reviewTask,
                      sourcePaths: c.source
                        .split("\n")
                        .map((value) => value.trim())
                        .filter(Boolean),
                      checkId: c.checkId,
                      ...(!c.checkId ? { purpose: "proposal-only" as const } : {}),
                      limits: {
                        maxRequests: c.requests,
                        maxOutputTokens: c.tokens,
                        runTimeoutMs: c.runMs,
                        taskTimeoutMs: c.taskMs,
                      },
                    }),
                  );
                }}
              >
                {offline ? "Prepare offline development" : "Prepare configured development"}
              </button>
            ))}
          </div>
          {!c.state?.checks.length && (
            <p className="notice">
              No project-code execution is enabled. Proposal generation is available independently.
              Project execution requires a separately approved host check and execution boundary.
              See Settings → Permissions and Execution and docs/agent-assisted-development.md; this
              interface cannot authorize a command.
            </p>
          )}
        </>
      )}
      {run && (
        <article>
          <h3>
            {run.mode === "live" ? "Live execution scope" : "Offline simulation scope"} ·{" "}
            {run.phase}
          </h3>
          <p>{run.workspacePath}</p>
          <p className="small digest">Scope {run.digest}</p>
          <p>
            Provider requests used: {run.requestsUsed} / {run.request.limits.maxRequests}. Token
            usage, when supplied by the adapter, appears in the recorded task results; missing usage
            is unavailable, never zero. CLI token caps are unavailable.
          </p>
          <details>
            <summary>Frozen scope, criteria and request limits</summary>
            <pre>
              {JSON.stringify(
                {
                  workflow: run.configuration.workflows.find(
                    (item) => item.id === run.request.workflowId,
                  ),
                  agents: run.configuration.agents,
                  connections: run.connections,
                  sources: run.sources,
                  verifierSources: run.verifierSources,
                  limits: run.request.limits,
                  usage: run.usage ?? "Unavailable until settled",
                },
                null,
                2,
              )}
            </pre>
          </details>
          {run.request.purpose === "proposal-only" && (
            <p className="notice">
              Proposal generation only. No project-code execution is authorized; functional
              correctness remains unverified.
            </p>
          )}
          {run.reason && <p className="error-banner">{run.reason}</p>}
          {run.phase === "prepared" && (
            <>
              <label className="approval-check">
                <input
                  type="checkbox"
                  checked={c.approved === run.digest}
                  onChange={(event) => c.setApproved(event.target.checked ? run.digest : "")}
                />
                I approve this exact{" "}
                {run.mode === "live"
                  ? "live provider data transmission and bounded request"
                  : "offline agent"}{" "}
                scope, workflow, criteria, models, source hashes and deadlines.
              </label>
              <button
                className="primary"
                disabled={disabled || c.approved !== run.digest}
                onClick={() =>
                  void c.action(() => c.client!.start(run.id, run.digest, run.mode === "live"))
                }
              >
                Start approved agents
              </button>
            </>
          )}
          {run.proposal && (
            <>
              <h3>Exact proposed changes</h3>
              {run.proposal.proposal.files.map((file) => (
                <div className="change-file" key={file.path}>
                  <h4>{file.path}</h4>
                  <pre className="change-diff" aria-label={`Development diff ${file.path}`}>
                    {readableDiff(file.before, file.content).map((line, index) => (
                      <span className={line.kind} key={index}>
                        {line.kind === "added" ? "+ " : line.kind === "removed" ? "− " : "  "}
                        {line.text}
                        {"\n"}
                      </span>
                    ))}
                  </pre>
                </div>
              ))}
              {run.phase === "awaiting_changes" && (
                <>
                  <label className="approval-check">
                    <input
                      type="checkbox"
                      checked={c.changeApproval === run.proposal.proposal.digest}
                      onChange={(event) =>
                        c.setChangeApproval(
                          event.target.checked ? run.proposal!.proposal.digest : "",
                        )
                      }
                    />
                    I approve only these exact file paths and contents.
                  </label>
                  <button
                    disabled={disabled || c.changeApproval !== run.proposal.proposal.digest}
                    onClick={() =>
                      void c.action(() =>
                        c.client!.apply(run.id, run.digest, run.proposal!.proposal.digest),
                      )
                    }
                  >
                    Apply approved proposal
                  </button>
                </>
              )}
            </>
          )}
          {run.request.purpose !== "proposal-only" &&
            ["awaiting_changes", "awaiting_verification"].includes(run.phase) && (
              <button
                disabled={disabled}
                onClick={() => {
                  c.setExecutionApproval("");
                  void c.action(() => c.client!.review(run.id, run.digest));
                }}
              >
                Prepare functional execution review
              </button>
            )}
          {run.review && run.phase === "awaiting_verification" && (
            <>
              <h3>Separate project-code execution approval</h3>
              <p className="notice">
                Project code can have external side effects, forge stdout/exit receipts, and is not
                OS-isolated. A passed command contract does not establish arbitrary semantic
                correctness. Completion also requires independently configured host file criteria;
                legacy command-only checks cannot complete a run. This approval grants only the
                frozen host command; it does not grant shell or agent write permissions.
              </p>
              <dl className="execution-facts">
                <dt>Executable</dt>
                <dd>
                  <code>{run.review.command.executable}</code>
                </dd>
                <dt>Arguments</dt>
                <dd>
                  <code>{JSON.stringify(run.review.command.args)}</code>
                </dd>
                <dt>Working directory</dt>
                <dd>
                  <code>{run.review.workingDirectory}</code>
                </dd>
                <dt>Deadline</dt>
                <dd>{duration(run.review.command.timeoutMs)}</dd>
                <dt>Expected stdout</dt>
                <dd>
                  <pre>{JSON.stringify(run.review.expectedStdout)}</pre>
                </dd>
                <dt>Independent acceptance</dt>
                <dd>
                  <pre>{JSON.stringify(run.review.criteria ?? [], null, 2)}</pre>
                </dd>
                <dt>Approval digest</dt>
                <dd>
                  <code>{run.review.digest}</code>
                </dd>
              </dl>
              <details>
                <summary>Bound file versions and full execution review</summary>
                <pre>{JSON.stringify(run.review, null, 2)}</pre>
              </details>
              <label className="approval-check">
                <input
                  type="checkbox"
                  checked={c.executionApproval === run.review.digest}
                  onChange={(event) =>
                    c.setExecutionApproval(event.target.checked ? run.review!.digest : "")
                  }
                />
                I separately authorize this exact project-code execution, working directory,
                arguments and file versions.
              </label>
              <button
                disabled={disabled || c.executionApproval !== run.review.digest}
                onClick={() =>
                  void c.action(() => c.client!.verify(run.id, run.digest, run.review!.digest))
                }
              >
                Execute approved functional check
              </button>
            </>
          )}
          {run.evidence && (
            <>
              <h3>Functional evidence</h3>
              <FunctionalReceipt evidence={run.evidence} />
            </>
          )}
          {run.phase === "verified" && (
            <p className="notice">
              Scoped functional verification passed. Use Preview for the separately started approved
              server. Use Git to review specific staging, a local commit and a separately approved
              push. No Git action is automatic.
            </p>
          )}
          {![
            "proposal_applied",
            "verified",
            "execution_failed",
            "verification_failed",
            "cancelled",
            "timed_out",
            "reconciliation_required",
          ].includes(run.phase) && (
            <button
              disabled={disabled || run.phase === "applying"}
              onClick={() => void c.action(() => c.client!.cancel(run.id, run.digest))}
            >
              Cancel development
            </button>
          )}
        </article>
      )}
    </section>
  );
}

function FunctionalReceipt({ evidence }: { evidence: FunctionalEvidence }) {
  return (
    <div className="functional-receipt">
      <p className={evidence.passed ? "notice" : "error-banner"}>{evidence.reason}</p>
      <dl className="execution-facts">
        <dt>Declared functional criteria</dt>
        <dd>{evidence.passed ? "Passed" : "Failed"}</dd>
        <dt>Duration</dt>
        <dd>{duration(evidence.durationMs)}</dd>
        <dt>Verifier</dt>
        <dd>
          <code>{evidence.verifier}</code>
        </dd>
        <dt>Exit code</dt>
        <dd>{evidence.execution.exitCode ?? "Unavailable"}</dd>
      </dl>
      {evidence.observations?.length ? (
        <ul>
          {evidence.observations.map((item) => (
            <li key={item.id}>
              <strong>
                {item.passed ? "Passed" : "Failed"}: {item.path}
              </strong>{" "}
              · {item.referenceId}
              <p>{item.reason}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p>No independent host observations. A process receipt cannot establish completion.</p>
      )}
      <details>
        <summary>Recorded process evidence and file versions</summary>
        <pre>{JSON.stringify(evidence, null, 2)}</pre>
      </details>
    </div>
  );
}
