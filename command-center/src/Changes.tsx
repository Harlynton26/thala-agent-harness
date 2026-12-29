import { useEffect, useRef, useState } from "react";
import type { ChangeView, GitInspection } from "../server/change-contracts.js";
import type { ChangesClient } from "./api.js";
/** Whole-file replacement diff: unchanged prefix/suffix collapse, changed regions remain exact. */
export function readableDiff(
  before: string | null,
  after: string,
): { kind: string; text: string }[] {
  const old = before === null ? [] : before.split("\n"),
    next = after.split("\n");
  let prefix = 0,
    suffix = 0;
  while (prefix < old.length && prefix < next.length && old[prefix] === next[prefix]) prefix++;
  while (
    suffix < old.length - prefix &&
    suffix < next.length - prefix &&
    old[old.length - suffix - 1] === next[next.length - suffix - 1]
  )
    suffix++;
  return [
    ...old.slice(Math.max(0, prefix - 3), prefix).map((text) => ({ kind: "context", text })),
    ...old.slice(prefix, old.length - suffix).map((text) => ({ kind: "removed", text })),
    ...next.slice(prefix, next.length - suffix).map((text) => ({ kind: "added", text })),
    ...next
      .slice(next.length - suffix, next.length - suffix + 3)
      .map((text) => ({ kind: "context", text })),
  ];
}
export function useChangesController({
  client,
  connected,
}: {
  client?: ChangesClient | undefined;
  connected: boolean;
}) {
  const [views, setViews] = useState<ChangeView[]>([]),
    [selected, setSelected] = useState(""),
    [reviewed, setReviewed] = useState("");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [git, setGit] = useState<GitInspection | null>(null),
    [path, setPath] = useState("");
  const generation = useRef(0);
  const view = views.find((item) => item.proposal.id === selected);
  async function action(operation: () => Promise<void>) {
    const version = ++generation.current;
    setBusy(true);
    setError("");
    setReviewed("");
    try {
      await operation();
    } catch {
      if (version === generation.current)
        setError(
          "Operation rejected or unavailable. Reload proposals; interrupted applications require manual reconciliation.",
        );
    } finally {
      if (version === generation.current) setBusy(false);
    }
  }
  async function reload() {
    if (!client) return;
    const version = generation.current;
    const items = await client.list();
    if (version === generation.current) {
      setViews(items);
      setReviewed("");
      setSelected((value) =>
        items.some((item) => item.proposal.id === value) ? value : (items[0]?.proposal.id ?? ""),
      );
    }
  }
  useEffect(() => {
    generation.current++;
    setViews([]);
    setSelected("");
    setReviewed("");
    setGit(null);
    if (connected && client) void action(reload);
    return () => {
      generation.current++;
    };
  }, [client, connected]);
  return {
    client,
    connected,
    views,
    setViews,
    selected,
    setSelected,
    reviewed,
    setReviewed,
    busy,
    error,
    git,
    setGit,
    path,
    setPath,
    generation,
    view,
    action,
    reload,
  };
}
export function ChangesView({
  controller,
  omitProposalId,
}: {
  controller: ReturnType<typeof useChangesController>;
  omitProposalId?: string | undefined;
}) {
  const {
    client,
    connected,
    views,
    setViews,
    selected,
    setSelected,
    reviewed,
    setReviewed,
    busy,
    error,
    git,
    setGit,
    path,
    setPath,
    generation,
    view: selectedView,
    action,
    reload,
  } = controller;
  const visibleViews = views.filter((item) => item.proposal.id !== omitProposalId);
  const view = selectedView?.proposal.id === omitProposalId ? undefined : selectedView;
  return (
    <section className="panel" id="changes" aria-labelledby="changes-title">
      <h2 id="changes-title">Proposal history</h2>
      <p className="muted">
        Agent proposals are untrusted data. Review exact paths and contents before approving. CLI
        agents remain read-only.
      </p>
      {error && (
        <p role="alert" className="error-banner">
          {error}
        </p>
      )}
      <div className="controls">
        <button disabled={!client || !connected || busy} onClick={() => void action(reload)}>
          Reload proposals
        </button>
        <button
          disabled={!client || !connected || busy}
          onClick={() =>
            void action(async () => {
              const version = generation.current;
              await client!.offline();
              if (version === generation.current) await reload();
            })
          }
        >
          Run offline proposal agent
        </button>
      </div>
      <label>
        Proposal
        <select
          value={visibleViews.some((item) => item.proposal.id === selected) ? selected : ""}
          disabled={busy || !connected}
          onChange={(event) => {
            setSelected(event.target.value);
            setReviewed("");
          }}
        >
          <option value="">Choose a proposal</option>
          {visibleViews.map((item) => (
            <option key={item.proposal.id} value={item.proposal.id}>
              {item.proposal.author.id} · {item.status} · {item.proposal.id.slice(0, 8)}
            </option>
          ))}
        </select>
      </label>
      {view && (
        <div>
          <p>
            <strong>{view.status}</strong> · Workspace: <code>{view.proposal.workspaceId}</code> ·
            Offline agent: <code>{view.proposal.author.id}</code>
          </p>
          <p className="small">
            Proposal digest <code className="digest">{view.proposal.digest}</code>
          </p>
          {view.proposal.files.map((file) => (
            <article className="change-file" key={file.path}>
              <h3>
                {file.before === null ? "New file" : "Modify"}: {file.path}
              </h3>
              <p className="small muted">
                Base: {file.baseVersion ?? "must not exist"}
                <br />
                Proposed SHA-256: {file.contentHash}
              </p>
              <pre className="change-diff" aria-label={`Proposed diff ${file.path}`} tabIndex={0}>
                {readableDiff(file.before, file.content).map((line, index) => (
                  <span className={line.kind} key={index}>
                    {line.kind === "added" ? "+ " : line.kind === "removed" ? "− " : "  "}
                    {line.text}
                    {"\n"}
                  </span>
                ))}
              </pre>
              <details>
                <summary>Full original and proposed content</summary>
                <h4>Original</h4>
                <pre>{file.before ?? "(file absent)"}</pre>
                <h4>Proposed</h4>
                <pre>{file.content}</pre>
              </details>
            </article>
          ))}
          <p className="notice">
            Verification confirms exact written bytes, not functional or semantic correctness.
            Partial application requires reconciliation; THALA will not automatically replay or roll
            back.
          </p>
          {view.status === "proposed" && (
            <>
              <label className="approval-check">
                <input
                  type="checkbox"
                  checked={reviewed === view.proposal.digest}
                  disabled={busy || !connected}
                  onChange={(event) =>
                    setReviewed(event.target.checked ? view.proposal.digest : "")
                  }
                />
                I reviewed these exact paths and contents and approve applying this proposal.
              </label>
              <button
                className="primary"
                disabled={!client || !connected || busy || reviewed !== view.proposal.digest}
                onClick={() =>
                  void action(async () => {
                    const version = generation.current;
                    const result = await client!.apply(
                      view.proposal.id,
                      view.proposal.digest,
                      view.proposal.files.map((file) => file.path),
                    );
                    if (version === generation.current) {
                      setViews((items) =>
                        items.map((item) =>
                          item.proposal.id === result.proposal.id ? result : item,
                        ),
                      );
                      setReviewed("");
                    }
                  })
                }
              >
                Approve and apply reviewed changes
              </button>
            </>
          )}
          {view.evidence.length > 0 && (
            <details open>
              <summary>Application verification evidence</summary>
              {view.evidence.map((item) => (
                <p key={item.path}>
                  {item.path}: {item.passed ? "Exact bytes verified" : "Verification failed"}
                  <br />
                  <code>{item.observedHash}</code>
                </p>
              ))}
            </details>
          )}
        </div>
      )}
      {!visibleViews.length && (
        <p className="muted">
          {omitProposalId
            ? "No other proposals in the connected workspace."
            : "No proposals in the connected workspace. Connect a workspace, then reload. Offline proposal generation never applies files."}
        </p>
      )}
      <h3>Git inspection</h3>
      <p className="small muted">
        Read-only, bounded inspection. Sensitive/unsupported paths are excluded. No staging, commits
        or pushes.
      </p>
      <div className="controls">
        <button
          disabled={!client || !connected || busy}
          onClick={() =>
            void action(async () => {
              const version = generation.current;
              const value = await client!.gitStatus();
              if (version === generation.current) setGit(value);
            })
          }
        >
          Read Git status
        </button>
        <label>
          Relative source file
          <input value={path} maxLength={2048} onChange={(event) => setPath(event.target.value)} />
        </label>
        <button
          disabled={!client || !connected || busy || !path}
          onClick={() =>
            void action(async () => {
              const version = generation.current;
              const value = await client!.gitDiff(path);
              if (version === generation.current) setGit(value);
            })
          }
        >
          Read Git diff
        </button>
      </div>
      {git && (
        <div>
          <p>
            Git: {git.status}
            {git.truncated && " · output limit reached"}
          </p>
          <pre aria-label="Git inspection">{git.text}</pre>
        </div>
      )}
    </section>
  );
}

export function Changes(props: Parameters<typeof useChangesController>[0]) {
  const controller = useChangesController(props);
  return <ChangesView controller={controller} />;
}
