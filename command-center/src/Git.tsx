import { useEffect, useRef, useState } from "react";
import type { GitActionView, GitState } from "../server/git-contracts.js";
import type { GitClient } from "./api.js";
export function useGitController({
  client,
  connected,
}: {
  client?: GitClient | undefined;
  connected: boolean;
}) {
  const [state, setState] = useState<GitState | null>(null),
    [history, setHistory] = useState<GitActionView[]>([]),
    [review, setReview] = useState<GitActionView | null>(null);
  const [selected, setSelected] = useState<string[]>([]),
    [message, setMessage] = useState(""),
    [remote, setRemote] = useState(""),
    [checked, setChecked] = useState(""),
    [file, setFile] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const generation = useRef(0);
  async function action(operation: (current: () => boolean) => Promise<void>) {
    const version = ++generation.current;
    setBusy(true);
    setError("");
    setChecked("");
    try {
      await operation(() => version === generation.current);
    } catch {
      if (version === generation.current)
        setError(
          "Git operation rejected, unavailable, stale, or uncertain. Refresh state and inspect durable history; do not repeat an ambiguous action.",
        );
    } finally {
      if (version === generation.current) setBusy(false);
    }
  }
  async function refresh(current: () => boolean) {
    if (!client) return;
    const [value, records] = await Promise.all([client.state(), client.actions()]);
    if (!current()) return;
    setState(value);
    setHistory(records);
    setSelected([]);
    setReview(null);
    setFile("");
    setRemote(value.remotes.find((item) => item.permitted)?.name ?? "");
  }
  useEffect(() => {
    generation.current++;
    setState(null);
    setHistory([]);
    setReview(null);
    setChecked("");
    setSelected([]);
    if (client && connected) void action(refresh);
    return () => {
      generation.current++;
    };
  }, [client, connected]);
  const disabled = busy || !connected || !client;
  const blocked =
    disabled || !state?.available || !state.localActions || state.reconciliationRequired;
  const chosen = state?.files.find((item) => item.path === file);
  const proposal = review?.action;
  return {
    client,
    connected,
    state,
    history,
    review,
    setReview,
    selected,
    setSelected,
    message,
    setMessage,
    remote,
    setRemote,
    checked,
    setChecked,
    file,
    setFile,
    busy,
    error,
    action,
    refresh,
    disabled,
    blocked,
    chosen,
    proposal,
    setState,
    setHistory,
  };
}
export function GitView({ controller }: { controller: ReturnType<typeof useGitController> }) {
  const {
    client,
    connected,
    state,
    history,
    review,
    setReview,
    selected,
    setSelected,
    message,
    setMessage,
    remote,
    setRemote,
    checked,
    setChecked,
    file,
    setFile,
    busy,
    error,
    action,
    refresh,
    disabled,
    blocked,
    chosen,
    proposal,
    setState,
    setHistory,
  } = controller;
  return (
    <section className="panel" id="git" aria-labelledby="git-title">
      <h2 id="git-title">Repository review</h2>
      <p className="muted">
        Review files, stage exact bytes, commit locally, then separately approve any push. Agent
        permissions remain read-only.
      </p>
      <button disabled={disabled} onClick={() => void action(refresh)}>
        Refresh repository
      </button>
      {error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}
      {!state?.available ? (
        <p className="notice">
          {busy && !state
            ? "Inspecting the approved repository…"
            : (state?.reason ??
              "Connect an approved workspace and refresh. Local projects do not need Git to use Workspace, Preview or Changes.")}
        </p>
      ) : (
        <>
          <dl className="git-facts">
            <dt>Branch</dt>
            <dd>{state.branch ?? "Detached HEAD (mutations disabled)"}</dd>
            <dt>Commit</dt>
            <dd>
              <code>{state.head ?? "No commits yet"}</code>
            </dd>
            <dt>Author</dt>
            <dd>
              {state.author
                ? `${state.author.name} <${state.author.email}>`
                : "Host commit identity not configured"}
            </dd>
          </dl>
          {!state.localActions && (
            <p className="notice">
              Local Git actions are disabled by host policy. Read-only inspection is available.
            </p>
          )}
          {state.reconciliationRequired && (
            <p role="alert" className="error-banner">
              An active or interrupted Git action requires host reconciliation. No mutations will be
              repeated automatically.
            </p>
          )}
          <h3>Remotes</h3>
          {state.remotes.length ? (
            state.remotes.map((item) => (
              <p key={item.name}>
                <strong>{item.name}</strong>
                <br />
                Fetch: <code>{item.fetch}</code>
                <br />
                Push: <code>{item.push}</code>
                <br />
                {item.permitted
                  ? "Host-approved push destination for this branch"
                  : "Push not approved by host policy"}
              </p>
            ))
          ) : (
            <p>No remotes configured. Local commits remain available.</p>
          )}
          <h3>Files</h3>
          <p className="small muted">
            Select existing supported text files. Excluded, binary, deleted, renamed or conflicting
            staged files block commits. Staging preserves exact bytes without filters.
          </p>
          {state.omitted > 0 && (
            <p className="notice">
              {state.omitted} unsupported, excluded or over-budget entries omitted;{" "}
              {state.blockedStaged} staged entries block commits. No partial staged review can
              authorize a commit.
            </p>
          )}
          <ul className="git-files">
            {state.files.map((item) => (
              <li key={item.path}>
                <label>
                  <input
                    type="checkbox"
                    aria-label={`Stage ${item.path}`}
                    disabled={blocked || !item.canStage}
                    checked={selected.includes(item.path)}
                    onChange={(event) => {
                      setSelected((items) =>
                        event.target.checked
                          ? [...items, item.path]
                          : items.filter((path) => path !== item.path),
                      );
                      setReview(null);
                      setChecked("");
                    }}
                  />
                  <code>
                    {item.index}
                    {item.worktree}
                  </code>{" "}
                  {item.path}
                </label>
                <button onClick={() => setFile(item.path)}>Inspect {item.path}</button>
              </li>
            ))}
          </ul>
          {!state.files.length && <p>No supported changed files.</p>}
          {chosen && (
            <details open>
              <summary>Changes: {chosen.path}</summary>
              <h4>Staged</h4>
              <pre>{chosen.stagedDiff || "No staged diff"}</pre>
              <h4>Unstaged</h4>
              <pre>{chosen.unstagedDiff || "No unstaged diff"}</pre>
            </details>
          )}
          <button
            disabled={blocked || !selected.length || !state.branch}
            onClick={() =>
              void action(async (current) => {
                const value = await client!.prepare("stage", {
                  fingerprint: state.fingerprint,
                  paths: selected,
                });
                if (current()) setReview(value);
              })
            }
          >
            Review selected staging
          </button>
          <h3>Exact staged diff</h3>
          <pre aria-label="Exact staged diff" tabIndex={0}>
            {state.stagedDiff || "No supported staged changes"}
          </pre>
          <label>
            Commit message
            <textarea
              value={message}
              maxLength={2000}
              disabled={disabled}
              onChange={(event) => {
                setMessage(event.target.value);
                setReview(null);
                setChecked("");
              }}
            />
          </label>
          <p className="small muted">
            THALA commits do not run hooks or signing programs. Run project checks separately before
            approval.
          </p>
          <button
            disabled={
              blocked ||
              !state.branch ||
              !state.author ||
              !message.trim() ||
              !state.stagedDiff ||
              !!state.blockedStaged
            }
            onClick={() =>
              void action(async (current) => {
                const value = await client!.prepare("commit", {
                  fingerprint: state.fingerprint,
                  message,
                });
                if (current()) setReview(value);
              })
            }
          >
            Review local commit
          </button>
          <h3>Push</h3>
          <label>
            Approved destination
            <select
              value={remote}
              disabled={disabled}
              onChange={(event) => {
                setRemote(event.target.value);
                setReview(null);
                setChecked("");
              }}
            >
              <option value="">Choose a remote</option>
              {state.remotes
                .filter((item) => item.permitted)
                .map((item) => (
                  <option key={item.name} value={item.name}>
                    {item.name} · {item.push}
                  </option>
                ))}
            </select>
          </label>
          <p className="notice">
            A push uploads the approved commit and reachable history. Commit approval does not
            approve pushing. Existing Git authentication is separate from model authentication.
          </p>
          <button
            disabled={blocked || !state.head || !state.branch || !remote}
            onClick={() =>
              void action(async (current) => {
                const value = await client!.prepare("push", {
                  fingerprint: state.fingerprint,
                  remote,
                });
                if (current()) setReview(value);
              })
            }
          >
            Review push separately
          </button>
        </>
      )}
      {proposal && review && (
        <article className="git-review">
          <h3>Review {proposal.kind === "commit" ? "local commit" : proposal.kind}</h3>
          <p>
            Branch: <strong>{proposal.branch}</strong>
            <br />
            Commit: <code>{proposal.commit ?? "(initial commit)"}</code>
            <br />
            Destination: <code>{proposal.destination?.push ?? "Local repository only"}</code>
          </p>
          {proposal.paths.length > 0 && <p>Only: {proposal.paths.join(", ")}</p>}
          {proposal.message && <pre>{proposal.message}</pre>}
          <pre aria-label="Git action diff">
            {proposal.stagedDiff || "No new diff; push the exact commit shown above."}
          </pre>
          <p className="small">
            Approval digest: <code className="digest">{proposal.digest}</code>
            <br />
            Expires: {proposal.expiresAt}
          </p>
          {review.status === "prepared" ? (
            <>
              <label className="approval-check">
                <input
                  type="checkbox"
                  checked={checked === proposal.digest}
                  disabled={disabled}
                  onChange={(event) => setChecked(event.target.checked ? proposal.digest : "")}
                />
                I approve this exact {proposal.kind} action, branch, content and destination.
              </label>
              <button
                className="primary"
                disabled={disabled || checked !== proposal.digest}
                onClick={() =>
                  void action(async (current) => {
                    const result = await client!.approve(proposal.id, proposal.digest);
                    if (!current()) return;
                    setReview(result);
                    const [next, records] = await Promise.all([client!.state(), client!.actions()]);
                    if (current()) {
                      setState(next);
                      setHistory(records);
                      setSelected([]);
                    }
                  })
                }
              >
                {proposal.kind === "push"
                  ? "Approve and push exact commit"
                  : proposal.kind === "commit"
                    ? "Approve local commit"
                    : "Approve staging selected files"}
              </button>
            </>
          ) : (
            <p>
              {review.status}: {review.evidence}
            </p>
          )}
        </article>
      )}
      {state?.diagnostic && (
        <p className="notice">
          Inspection diagnostic: {state.diagnostic}. No automatic retry.{" "}
          {state.diagnostic === "review_limit" &&
            "The bounded catalog cannot represent this repository safely. Review a smaller project or resolve changes locally; no staged content may be silently truncated."}{" "}
          {state.diagnostic === "review_required" &&
            "The host must review repository metadata/configuration and the bounded review size. A linked worktree, unsupported configuration, sensitive data, or an oversized diff can require review. Keep safeguards enabled; refresh only after resolving the cause."}
        </p>
      )}
      <h3>Git action history</h3>
      {history.length ? (
        <ul>
          {history.map((item) => (
            <li key={item.action.id}>
              <strong>
                {item.action.kind} · {item.status}
              </strong>{" "}
              · {item.action.createdAt}
              <details>
                <summary>Approval and outcome</summary>
                <pre>{JSON.stringify(item, null, 2)}</pre>
              </details>
            </li>
          ))}
        </ul>
      ) : (
        <p>No Git actions recorded for this workspace.</p>
      )}
    </section>
  );
}

export function Git(props: Parameters<typeof useGitController>[0]) {
  const controller = useGitController(props);
  return <GitView controller={controller} />;
}
