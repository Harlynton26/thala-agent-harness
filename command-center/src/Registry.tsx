import { useEffect, useState, type ReactNode } from "react";
import { definitionDraft, useDefinitions } from "./Definitions.js";
import { DefinitionReview } from "./DefinitionReview.js";
import type { AgentDefinition, HarnessConfiguration } from "../../dist/src/configuration.js";
import type { DefinitionBundle } from "../server/definitions.js";
import type { ConnectionInfo } from "../server/contracts.js";
import { providerName, connectionReadiness } from "./Providers.js";
export function uniqueAgentId(name: string, used: readonly string[]): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .replace(/^[^a-z]+/, "")
      .slice(0, 40) || "agent";
  let id = base,
    n = 2;
  while (used.includes(id)) id = `${base}-${n++}`;
  return id;
}
export function Registry({
  state: s,
  configuration,
  connections,
  locked,
}: {
  state: ReturnType<typeof useDefinitions>;
  configuration: HarnessConfiguration | undefined;
  connections: readonly ConnectionInfo[];
  locked: boolean;
}) {
  const mode = String(s.form.mode ?? "list"),
    value = (key: string, fallback = "") => String(s.form[key] ?? fallback);
  const set = (key: string, v: string | boolean) => {
    s.setForm((f) => ({ ...f, [key]: v }));
    s.setPreview(null);
    s.setReviewed(false);
    s.setNotice("");
  };
  const disabled = !s.client || !s.connected || s.busy,
    agents = configuration?.agents ?? [],
    used = [
      ...agents.map((a) => a.id),
      ...s.list.items.flatMap((b) => b.agentSummaries?.map((a) => a.id) ?? []),
    ];
  const savedAgents = [
    ...new Map(
      s.list.items.flatMap((b) => (b.agentSummaries ?? []).map((a) => [a.id, { a, b }] as const)),
    ).values(),
  ];
  useEffect(() => {
    if (!s.client || !s.connected) return;
    let active = true;
    void s.client
      .list()
      .then((list) => {
        if (active) s.setList(list);
      })
      .catch(() => {
        if (active)
          s.setNotice("Saved definitions could not be refreshed. Reconnect before saving.");
      });
    return () => {
      active = false;
    };
  }, [s.client, s.connected]);
  const connection = connections.find((c) => c.id === value("connection", "offline-echo"));
  const nextVersion = (id: string) => {
    const versions = s.list.items
      .filter((b) => b.id === id)
      .map((b) => b.version.split(".").map(Number))
      .sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!);
    const last = versions.at(-1);
    return last ? `${last[0]}.${last[1]}.${last[2]! + 1}` : "1.0.0";
  };
  function editAgent(a?: AgentDefinition) {
    const id =
      a?.connectionId ??
      connections.find((c) => c.enabled && c.provider === "offline")?.id ??
      connections[0]?.id ??
      "";
    s.setForm({
      mode: "agent",
      id: a?.id ?? "",
      idEdited: !!a,
      name: a?.name ?? "",
      role: a?.role ?? "",
      instructions: a?.instructions ?? "",
      connection: id,
      model: a?.model ?? connections.find((c) => c.id === id)?.models?.[0] ?? "",
      definitionId: a?.id ?? "",
      version: nextVersion(a?.id ?? ""),
      capabilities: JSON.stringify(
        a?.capabilities ?? ["text-output", "handoff-input", "cooperative-cancellation"],
      ),
    });
    s.edit(" ");
  }
  const review = async (text = s.text) => {
    s.edit(text);
    s.setPreview(await s.client!.preview(text, "store"));
  };
  const { exported, setExported } = s;
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!exported) {
      setUrl("");
      return;
    }
    const next = URL.createObjectURL(
      new Blob([exported.text + "\n"], { type: "application/json" }),
    );
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [exported]);
  const exportObject = (object: unknown, id: string, version: string) =>
    setExported({ text: JSON.stringify(object, null, 2), filename: `${id}-${version}.json` });
  const exportAgent = (a: AgentDefinition, version = "1.0.0") =>
    exportObject(
      { format: "thala.agent", schemaVersion: 1, id: a.id, name: a.name, version, agent: a },
      a.id,
      version,
    );
  function row(
    a: Omit<AgentDefinition, "instructions" | "capabilities">,
    key: string,
    actions: ReactNode,
  ) {
    const c = connections.find((c) => c.id === a.connectionId);
    const ready =
      c && c.provider === a.provider && (!c.models || c.models.includes(a.model))
        ? connectionReadiness(c)
        : "Incompatible connection or model";
    return (
      <li key={key}>
        <div>
          <strong>{a.name}</strong>
          <p>{a.role}</p>
        </div>
        <div>
          <small>Provider</small>
          <p>{providerName(a.provider)}</p>
        </div>
        <div>
          <small>Model</small>
          <p>{a.model}</p>
        </div>
        <div>
          <small>Connection readiness</small>
          <p>{ready}</p>
        </div>
        <div className="controls">{actions}</div>
      </li>
    );
  }
  if (!s.client)
    return <p>Agent definition management is unavailable on this engine connection.</p>;
  return (
    <section className="registry" aria-label="Agent definitions">
      <div className="controls registry-toolbar">
        <button className="primary" disabled={disabled} onClick={() => editAgent()}>
          New Agent
        </button>
        <button
          disabled={disabled}
          onClick={() => {
            set("mode", "import");
            s.edit(" ");
          }}
        >
          Import Agent
        </button>
        <button
          disabled={disabled}
          onClick={() => {
            set("mode", "export");
            setExported(null);
          }}
        >
          Export Agent
        </button>
        <a href="#/settings/providers">Manage Connections</a>
        <button
          disabled={disabled}
          onClick={() => {
            set("mode", "teams");
            setExported(null);
          }}
        >
          Teams and saved definitions
        </button>
      </div>
      {s.error && (
        <p role="alert" className="error-banner">
          {s.error}
        </p>
      )}
      {s.notice && (
        <p role="status">
          {s.notice}{" "}
          {s.notice.startsWith("Configuration activated") && (
            <a href="#/workflows">Open Workflows</a>
          )}
        </p>
      )}
      {mode !== "list" && <button onClick={() => set("mode", "list")}>Back to agents</button>}
      {mode === "list" && (
        <>
          <h2>Active agents</h2>
          <ul className="registry-list">
            {agents.map((a) =>
              row(
                a,
                `active/${a.id}`,
                <>
                  <button disabled={disabled} onClick={() => editAgent(a)}>
                    Edit {a.name}
                  </button>
                  <button
                    disabled={disabled}
                    onClick={() => {
                      set("mode", "export");
                      exportAgent(a);
                    }}
                  >
                    Export {a.name}
                  </button>
                </>,
              ),
            )}
          </ul>
          {!agents.length && (
            <p>No active agents. Create or import a definition, then review activation.</p>
          )}
          <h2>Saved agents</h2>
          <p className="small muted">
            Latest saved snapshot per agent ID. All versions remain in Teams and saved definitions.
          </p>
          <ul className="registry-list">
            {savedAgents.map(({ a, b }) =>
              row(
                a,
                `${b.id}/${b.version}/${a.id}`,
                <>
                  <span className="small">
                    {b.name} · {b.version}
                  </span>
                  <button
                    disabled={disabled}
                    onClick={() =>
                      void s.action(async () => {
                        const bundle = await s.client!.export(b.id, b.version);
                        editAgent(bundle.configuration.agents.find((x) => x.id === a.id));
                      })
                    }
                  >
                    Edit saved {a.name} {b.version}
                  </button>
                  <button
                    disabled={disabled || locked}
                    onClick={() =>
                      void s.action(async () => {
                        const bundle = await s.client!.export(b.id, b.version);
                        set("mode", "import");
                        s.edit(JSON.stringify(bundle));
                        s.setPreview(await s.client!.preview(JSON.stringify(bundle), "activate"));
                      })
                    }
                  >
                    Review {a.name} {b.version}
                  </button>
                </>,
              ),
            )}
          </ul>
          {!s.list.items.length && (
            <p>No saved agents. Saving a definition does not activate it.</p>
          )}
        </>
      )}
      {mode === "agent" && (
        <form
          className="registry-form"
          aria-label="Agent editor"
          onSubmit={(e) => {
            e.preventDefault();
            void s.action(async () => {
              const a: AgentDefinition = {
                id: value("id"),
                name: value("name"),
                role: value("role"),
                instructions: value("instructions"),
                provider: connection?.provider ?? "",
                connectionId: value("connection"),
                model: value("model"),
                capabilities: JSON.parse(value("capabilities", "[]")),
              };
              const b = definitionDraft({ agents: [a], workflows: [] });
              b.id = value("definitionId") || a.id;
              b.name = a.name;
              b.version = value("version", "1.0.0");
              await review(JSON.stringify(b));
            });
          }}
        >
          <h2>{s.form.idEdited ? "Edit agent" : "New agent"}</h2>
          <div className="development-form">
            <label>
              Name
              <input
                required
                maxLength={64}
                value={value("name")}
                onChange={(e) => {
                  set("name", e.target.value);
                  if (!s.form.idEdited) {
                    const id = uniqueAgentId(e.target.value, used);
                    set("id", id);
                    set("definitionId", id);
                  }
                }}
              />
            </label>
            <label>
              Role
              <input
                required
                maxLength={96}
                value={value("role")}
                onChange={(e) => set("role", e.target.value)}
              />
            </label>
            <label>
              Provider
              <select
                required
                value={value("connection")}
                onChange={(e) => {
                  set("connection", e.target.value);
                  set("model", connections.find((c) => c.id === e.target.value)?.models?.[0] ?? "");
                }}
              >
                {connections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {providerName(c.provider)} · {c.id} · {connectionReadiness(c)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Model
              {connection?.models?.length ? (
                <select
                  required
                  value={value("model")}
                  onChange={(e) => set("model", e.target.value)}
                >
                  {!connection.models.includes(value("model")) && (
                    <option value={value("model")}>{value("model") || "Choose a model"}</option>
                  )}
                  {connection.models.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              ) : (
                <input
                  required
                  maxLength={64}
                  value={value("model")}
                  onChange={(e) => set("model", e.target.value)}
                />
              )}
            </label>
          </div>
          <p className="small muted">
            {connection ? connectionReadiness(connection) : "Select a connection."}{" "}
            {!connection?.models?.length &&
              "No host model catalog; a typed model remains an unconfigured draft."}
          </p>
          <label>
            Instructions
            <textarea
              required
              maxLength={1024}
              rows={5}
              value={value("instructions")}
              onChange={(e) => set("instructions", e.target.value)}
            />
          </label>
          <details>
            <summary>Advanced</summary>
            <div className="development-form">
              <label>
                Agent ID
                <input
                  required
                  maxLength={48}
                  value={value("id")}
                  onChange={(e) => {
                    set("id", e.target.value);
                    set("idEdited", true);
                  }}
                />
              </label>
              <label>
                Definition ID
                <input
                  required
                  maxLength={48}
                  value={value("definitionId")}
                  onChange={(e) => set("definitionId", e.target.value)}
                />
              </label>
              <label>
                Definition version
                <input
                  required
                  value={value("version", "1.0.0")}
                  onChange={(e) => set("version", e.target.value)}
                />
              </label>
            </div>
            <p>Capabilities: {value("capabilities")}. No tools or permissions are granted.</p>
          </details>
          <button className="primary" disabled={disabled} type="submit">
            Review agent definition
          </button>
        </form>
      )}
      {mode === "import" && (
        <section className="registry-form">
          <h2>Import agent definitions</h2>
          <p>
            Import configuration data here. To connect an executable or model service, use{" "}
            <a href="#/settings/providers">Manage Connections</a>. An import never installs an
            integration or authorizes requests.
          </p>
          <label>
            Import JSON file
            <input
              type="file"
              accept=".json,application/json"
              disabled={disabled}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file)
                  void s.action(async () => {
                    if (file.size > 32768) throw Error();
                    s.edit(await file.text());
                    s.setNotice("File loaded. Preview before saving.");
                  });
                e.target.value = "";
              }}
            />
          </label>
          <label>
            Paste agent, team or versioned definition JSON
            <textarea
              value={s.text}
              maxLength={32768}
              spellCheck={false}
              onChange={(e) => s.edit(e.target.value)}
            />
          </label>
          <p className="small muted">
            Supported: THALA agent objects, thala.agent schema 1, thala.team schema 1,
            thala.definitions schema 1. External executable-agent formats are not compatible.
          </p>
          <button
            disabled={disabled || !s.text.trim()}
            onClick={() => void s.action(() => review())}
          >
            Preview import
          </button>
        </section>
      )}
      {mode === "teams" && (
        <section className="registry-form">
          <h2>Teams</h2>
          <p>
            Teams group definitions. Configure tasks in <a href="#/workflows">Workflows</a>;
            execution stays sequential.
          </p>
          {s.list.items.flatMap((b) =>
            (b.teamSummaries ?? []).map((t) => (
              <p key={`${b.id}/${b.version}/${t.id}`}>
                <strong>{t.name}</strong> · {t.agentIds.join(", ")} · {b.version}
              </p>
            )),
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void s.action(async () => {
                const ids = value("members").split(",").filter(Boolean),
                  selected = agents.filter((a) => ids.includes(a.id)),
                  id = value("teamId") || uniqueAgentId(value("teamName"), []);
                const b = definitionDraft({ agents: selected, workflows: [] });
                b.id = id;
                b.name = value("teamName");
                b.version = nextVersion(id);
                b.teams = [{ id, name: b.name, agentIds: ids }];
                await review(JSON.stringify(b));
              });
            }}
          >
            <label>
              Team name
              <input
                required
                maxLength={80}
                value={value("teamName")}
                onChange={(e) => set("teamName", e.target.value)}
              />
            </label>
            <fieldset>
              <legend>Active members</legend>
              {agents.map((a) => (
                <label className="approval-check" key={a.id}>
                  <input
                    type="checkbox"
                    checked={value("members").split(",").includes(a.id)}
                    onChange={(e) => {
                      const ids = new Set(value("members").split(",").filter(Boolean));
                      if (e.target.checked) ids.add(a.id);
                      else ids.delete(a.id);
                      set("members", [...ids].join(","));
                    }}
                  />
                  {a.name}
                </label>
              ))}
            </fieldset>
            <details>
              <summary>Advanced team ID</summary>
              <label>
                Team ID
                <input
                  maxLength={48}
                  value={value("teamId")}
                  onChange={(e) => set("teamId", e.target.value)}
                />
              </label>
            </details>
            <button disabled={disabled || !value("members")}>Review team definition</button>
          </form>
          <h2>Saved definitions</h2>
          {s.list.items.map((b) => (
            <div className="saved-definition" key={`${b.id}/${b.version}`}>
              <strong>
                {b.name} · {b.version}
              </strong>
              <p>
                {b.agents} agents · {b.teams} teams · {b.workflows} workflows
              </p>
              <div className="controls">
                <button
                  disabled={disabled}
                  onClick={() =>
                    void s.action(async () => {
                      const bundle = await s.client!.export(b.id, b.version);
                      set("mode", "import");
                      s.edit(JSON.stringify(bundle, null, 2));
                      s.setPreview(await s.client!.preview(JSON.stringify(bundle), "activate"));
                    })
                  }
                >
                  Open {b.id} {b.version}
                </button>
                <button
                  disabled={disabled}
                  onClick={() =>
                    void s.action(async () =>
                      exportObject(await s.client!.export(b.id, b.version), b.id, b.version),
                    )
                  }
                >
                  Export definition {b.id} {b.version}
                </button>
              </div>
            </div>
          ))}
        </section>
      )}
      {mode === "export" && (
        <section className="registry-form">
          <h2>Export agent</h2>
          <p>Configuration only; host credentials and permissions are excluded.</p>
          <label>
            Active agent
            <select value={value("exportId")} onChange={(e) => set("exportId", e.target.value)}>
              <option value="">Choose an agent</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={disabled || !agents.some((a) => a.id === value("exportId"))}
            onClick={() => exportAgent(agents.find((a) => a.id === value("exportId"))!)}
          >
            Prepare agent export
          </button>
          <h3>Saved agents</h3>
          {savedAgents.map(({ a, b }) => (
            <p key={`${b.id}/${b.version}/${a.id}`}>
              <button
                disabled={disabled}
                onClick={() =>
                  void s.action(async () => {
                    const bundle = await s.client!.export(b.id, b.version);
                    exportAgent(bundle.configuration.agents.find((x) => x.id === a.id)!, b.version);
                  })
                }
              >
                Export saved {a.name} · {b.name} {b.version}
              </button>
            </p>
          ))}
        </section>
      )}
      {["export", "teams"].includes(mode) && exported && (
        <section aria-label="Exported definition">
          <h2>Export ready</h2>
          <a href={url} download={exported.filename}>
            Download definition JSON
          </a>
          <label>
            Export JSON
            <textarea readOnly rows={6} value={exported.text} />
          </label>
        </section>
      )}
      {mode !== "list" && (
        <>
          <DefinitionReview state={s} locked={locked} />
          {(mode === "import" ||
            (["agent", "teams"].includes(mode) && s.notice.startsWith("Definition saved."))) &&
            s.text.trim() &&
            !s.preview && (
              <button
                disabled={disabled || locked}
                onClick={() =>
                  void s.action(async () =>
                    s.setPreview(await s.client!.preview(s.text, "activate")),
                  )
                }
              >
                Review activation
              </button>
            )}
        </>
      )}
    </section>
  );
}
