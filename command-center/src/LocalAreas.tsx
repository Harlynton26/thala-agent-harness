import { useEffect, useRef, useState } from "react";
import type { LocalStatus, WorkspaceFile, WorkspaceListing } from "../server/local-contracts.js";
import type { LocalClient } from "./api.js";
export function safePreviewOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.origin === value &&
      /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::[1-9][0-9]{0,4})?$/.test(value)
    );
  } catch {
    return false;
  }
}
export function useLocalAreasController({
  client,
  connected,
}: {
  client?: LocalClient | undefined;
  connected: boolean;
}) {
  const [state, setState] = useState<LocalStatus | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [previewError, setPreviewError] = useState(false);
  const [workspaceId, setWorkspaceId] = useState(""),
    [previewId, setPreviewId] = useState("");
  const [tree, setTree] = useState<Record<string, WorkspaceListing>>({}),
    [expanded, setExpanded] = useState<Set<string>>(new Set([""]));
  const [file, setFile] = useState<WorkspaceFile | null>(null),
    [viewport, setViewport] = useState<"desktop" | "mobile">("desktop"),
    [refresh, setRefresh] = useState(0);
  const generation = useRef(0);
  const install = (value: LocalStatus) => {
    if (
      !value ||
      !Array.isArray(value.workspaces) ||
      !Array.isArray(value.previews) ||
      !value.workspace ||
      !value.preview
    )
      throw new Error("Invalid local status");
    setState(value);
    setWorkspaceId(value.workspace.id ?? value.workspaces[0]?.id ?? "");
    setPreviewId(
      value.preview.id ??
        value.previews.find((item) => item.workspaceId === value.workspace.id)?.id ??
        "",
    );
  };
  async function act(
    operation: (current: () => boolean) => Promise<void>,
    scope: "workspace" | "preview" = "workspace",
  ) {
    const version = ++generation.current;
    setBusy(true);
    setError("");
    setPreviewError(scope === "preview");
    try {
      await operation(() => version === generation.current);
    } catch (reason) {
      if (version === generation.current) {
        setError(reason instanceof Error ? reason.message : "Local operation failed");
        setFile(null);
        if (scope === "preview")
          setState((value) =>
            value
              ? {
                  ...value,
                  preview: { ...value.preview, status: "unavailable", embedding: "unknown" },
                }
              : null,
          );
      }
    } finally {
      if (version === generation.current) setBusy(false);
    }
  }
  useEffect(() => {
    if (!connected || !client) {
      generation.current++;
      setState(null);
      setFile(null);
      setTree({});
      setBusy(false);
      return;
    }
    void act(async (current) => {
      const status = await client.status();
      if (!current()) return;
      install(status);
      if (status.workspace.status === "connected") {
        const listing = await client.list("");
        if (current()) setTree({ "": listing });
      }
    });
    return () => {
      generation.current++;
    };
  }, [client, connected]);
  async function chooseWorkspace() {
    if (!client) return;
    setFile(null);
    setTree({});
    setExpanded(new Set([""]));
    await act(async (current) => {
      const status = await client.connectWorkspace(workspaceId);
      if (!current()) return;
      install(status);
      const listing = await client.list("");
      if (current()) setTree({ "": listing });
    });
  }
  async function open(path: string, kind: string) {
    if (!client) return;
    if (kind === "directory") {
      if (expanded.has(path)) {
        setExpanded((value) => {
          const result = new Set(value);
          result.delete(path);
          return result;
        });
        return;
      }
      await act(async (current) => {
        const listing = await client.list(path);
        if (!current()) return;
        setTree((value) => ({ ...value, [path]: listing }));
        setExpanded((value) => new Set([...value, path]));
      });
    } else {
      setFile(null);
      await act(async (current) => {
        const result = await client.read(path);
        if (!current()) return;
        if (
          !result ||
          typeof result.text !== "string" ||
          typeof result.path !== "string" ||
          typeof result.bytes !== "number" ||
          result.bytes > 65536
        )
          throw new Error("Invalid file response");
        setFile(result);
      });
    }
  }
  function branch(path: string) {
    const listing = tree[path];
    return (
      listing && (
        <>
          <ul>
            {listing.entries.map((entry) => (
              <li key={entry.path}>
                <button
                  className={`file-entry ${entry.kind}`}
                  disabled={!connected || busy || (entry.kind === "file" && !entry.supported)}
                  aria-expanded={entry.kind === "directory" ? expanded.has(entry.path) : undefined}
                  onClick={() => void open(entry.path, entry.kind)}
                >
                  <span aria-hidden="true">
                    {entry.kind === "directory" ? (expanded.has(entry.path) ? "▾" : "▸") : "·"}
                  </span>
                  {entry.name}
                  {entry.kind === "file" && !entry.supported && <small> unsupported</small>}
                </button>
                {entry.kind === "directory" && expanded.has(entry.path) && branch(entry.path)}
              </li>
            ))}
          </ul>
          {listing.truncated && (
            <p className="notice">This folder listing is truncated (200 entries / 512 scanned).</p>
          )}
        </>
      )
    );
  }
  const preview = state?.previews.find(
    (item) =>
      item.id === state.preview.id &&
      item.workspaceId === state.workspace.id &&
      item.origin === state.preview.origin,
  );
  const approved =
    connected &&
    preview &&
    safePreviewOrigin(preview.origin) &&
    Number(new URL(preview.origin).port || 80) !== Number(window.location.port || 80) &&
    state?.workspace.status === "connected";
  return {
    client,
    connected,
    state,
    error,
    busy,
    previewError,
    workspaceId,
    setWorkspaceId,
    previewId,
    setPreviewId,
    tree,
    file,
    setFile,
    setTree,
    chooseWorkspace,
    act,
    install,
    branch,
    viewport,
    setViewport,
    refresh,
    setRefresh,
    preview,
    approved,
  };
}
export function LocalAreasView({
  controller,
  area = "both",
}: {
  controller: ReturnType<typeof useLocalAreasController>;
  area?: "workspace" | "preview" | "both";
}) {
  const {
    client,
    connected,
    state,
    error,
    busy,
    previewError,
    workspaceId,
    setWorkspaceId,
    previewId,
    setPreviewId,
    tree,
    file,
    setFile,
    setTree,
    chooseWorkspace,
    act,
    install,
    branch,
    viewport,
    setViewport,
    refresh,
    setRefresh,
    preview,
    approved,
  } = controller;
  return (
    <>
      {area !== "preview" && (
        <section className="panel local-area" id="workspace" aria-labelledby="workspace-title">
          <div className="section-heading">
            <h2 id="workspace-title">Project files</h2>
            <span className="badge">Read-only</span>
          </div>
          <p className="muted">
            Browse an approved project. Hidden files, sensitive configuration, links, and generated
            folders are excluded.
          </p>
          {!client && (
            <p className="notice">Local filesystem access is not configured by this host.</p>
          )}
          {error && !previewError && (
            <p className="error-banner" role="alert">
              {error}
            </p>
          )}
          <div className="controls">
            <label>
              Approved project
              <select
                value={workspaceId}
                disabled={!connected || busy}
                onChange={(event) => setWorkspaceId(event.target.value)}
              >
                <option value="">Choose a project</option>
                {state?.workspaces.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="primary"
              disabled={!client || !connected || !workspaceId || busy}
              onClick={() => void chooseWorkspace()}
            >
              Connect workspace
            </button>
            <button
              disabled={!client || !connected || !state?.workspace.id || busy}
              onClick={() => {
                setFile(null);
                setTree({});
                void act(async (current) => {
                  const result = await client!.disconnectWorkspace();
                  if (current()) install(result);
                });
              }}
            >
              Disconnect workspace
            </button>
          </div>
          <p className="local-connection" aria-live="polite">
            Workspace:{" "}
            {connected ? (state?.workspace.status ?? "Not checked") : "Engine disconnected"}
            <br />
            <code>{state?.workspace.path ?? "No project connected"}</code>
          </p>
          <div className="workspace-grid">
            <nav className="file-tree" aria-label="Project files">
              {tree[""] ? (
                branch("")
              ) : (
                <p className="muted small">Connect a project to load its folders.</p>
              )}
            </nav>
            <div className="file-view">
              <h3>{file?.path ?? "File viewer"}</h3>
              {file ? (
                <>
                  <p className="small muted">
                    {file.bytes} bytes · UTF-8 · Read-only
                    {file.redacted ? " · Sensitive values redacted" : ""}
                  </p>
                  <div className="source-view">
                    <pre className="line-numbers" aria-hidden="true">
                      {file.text
                        .split("\n")
                        .map((_, index) => index + 1)
                        .join("\n")}
                    </pre>
                    <pre tabIndex={0} aria-label="File contents">
                      {file.text}
                    </pre>
                  </div>
                </>
              ) : (
                <p className="muted">
                  Select a supported text or source file. Maximum 64 KiB; no editing or executable
                  preview.
                </p>
              )}
            </div>
          </div>
        </section>
      )}
      {area !== "workspace" && (
        <section className="panel local-area" id="preview" aria-labelledby="preview-title">
          <div className="section-heading">
            <h2 id="preview-title">Application</h2>
            <span className="badge">User-started server</span>
          </div>
          <p className="muted">
            Connect an explicitly approved localhost server for this workspace. THALA does not start
            it or proxy its content.
          </p>
          <div className="controls">
            <label>
              Approved development server
              <select
                value={previewId}
                disabled={!connected || busy}
                onChange={(event) => setPreviewId(event.target.value)}
              >
                <option value="">Choose a server</option>
                {state?.previews
                  .filter((item) => item.workspaceId === state.workspace.id)
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} · {item.origin}
                    </option>
                  ))}
              </select>
            </label>
            <button
              className="primary"
              disabled={
                !client ||
                !connected ||
                !previewId ||
                busy ||
                state?.workspace.status !== "connected"
              }
              onClick={() =>
                void act(async (current) => {
                  const result = await client!.connectPreview(previewId);
                  if (current()) {
                    install(result);
                    setRefresh((value) => value + 1);
                  }
                }, "preview")
              }
            >
              Connect preview
            </button>
            <button
              disabled={!client || !connected || !state?.preview.id || busy}
              onClick={() =>
                void act(async (current) => {
                  const result = await client!.checkPreview();
                  if (current()) {
                    install(result);
                    setRefresh((value) => value + 1);
                  }
                }, "preview")
              }
            >
              Refresh preview
            </button>
            <button
              disabled={!client || !connected || !state?.preview.id || busy}
              onClick={() =>
                void act(async (current) => {
                  const result = await client!.disconnectPreview();
                  if (current()) install(result);
                }, "preview")
              }
            >
              Disconnect preview
            </button>
          </div>
          {error && previewError && (
            <p className="error-banner" role="alert">
              {error}
            </p>
          )}
          <p className="local-connection" aria-live="polite">
            Preview: {connected ? (state?.preview.status ?? "Not checked") : "Engine disconnected"}
            {state?.preview.httpStatus ? ` · HTTP ${state.preview.httpStatus}` : ""}
            <br />
            <code>{state?.preview.origin ?? "No server connected"}</code>
          </p>
          {!state?.previews.length && (
            <p className="notice">
              No preview origins approved. The host must approve an exact localhost port for a
              workspace.
            </p>
          )}
          <div className="preview-toolbar">
            <div role="group" aria-label="Preview viewport">
              <button aria-pressed={viewport === "desktop"} onClick={() => setViewport("desktop")}>
                Desktop
              </button>
              <button aria-pressed={viewport === "mobile"} onClick={() => setViewport("mobile")}>
                Mobile
              </button>
            </div>
            {approved && preview && (
              <a href={preview.origin} target="_blank" rel="noopener noreferrer">
                Open in Browser ↗
              </a>
            )}
          </div>
          {approved &&
          preview &&
          state?.preview.status === "available" &&
          state.preview.embedding !== "blocked" ? (
            <>
              <p className="small muted">
                Browser and application policies decide whether embedding succeeds. A blank frame is
                not proof of availability; use Open in Browser if blocked.
              </p>
              <div className={`preview-screen ${viewport}`} data-testid="preview-screen">
                <iframe
                  key={`${preview.origin}-${refresh}`}
                  src={preview.origin}
                  title="Approved application preview"
                  sandbox="allow-scripts allow-same-origin"
                  referrerPolicy="no-referrer"
                />
              </div>
            </>
          ) : (
            <p className="preview-empty">
              {state?.preview.embedding === "blocked"
                ? "The application disallows embedding. Open it in your browser; THALA will not bypass that policy."
                : state?.preview.status === "unavailable"
                  ? "The approved server is unavailable. Start it separately, then refresh."
                  : state?.preview.status === "redirected"
                    ? "The server returned a redirect. THALA did not follow it."
                    : "Connect an approved server to preview the application."}
            </p>
          )}
        </section>
      )}
    </>
  );
}

export function LocalAreas(props: Parameters<typeof useLocalAreasController>[0]) {
  const controller = useLocalAreasController(props);
  return <LocalAreasView controller={controller} />;
}
