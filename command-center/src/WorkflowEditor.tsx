import { useEffect, type ReactNode } from "react";
import { definitionDraft, useDefinitions } from "./Definitions.js";
import { DefinitionReview } from "./DefinitionReview.js";
import { uniqueAgentId } from "./Registry.js";
import type { HarnessConfiguration, ConfiguredTask } from "../../dist/src/configuration.js";
export function WorkflowToolbar({
  state: s,
  workflows,
  workflowId,
  onSelect,
  locked,
  onAdvanced,
  advancedOpen,
  children,
}: {
  state: ReturnType<typeof useDefinitions>;
  workflows: HarnessConfiguration["workflows"];
  workflowId: string;
  onSelect: (id: string) => void;
  locked: boolean;
  onAdvanced?: () => void;
  advancedOpen?: boolean;
  children?: ReactNode;
}) {
  const disabled = !s.client || !s.connected || s.busy || locked;
  const selected = workflows.find((w) => w.id === workflowId);
  function editSelected() {
    if (!selected) return;
    const id = `workflow-${selected.id}`.slice(0, 48);
    const versions = s.list.items
      .filter((b) => b.id === id)
      .map((b) => b.version.split(".").map(Number))
      .sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]! || a[2]! - b[2]!);
    const last = versions.at(-1);
    s.setForm({
      mode: "workflow",
      editing: selected.id,
      id: selected.id,
      name: selected.name,
      tasks: JSON.stringify(selected.tasks),
      version: last ? `${last[0]}.${last[1]}.${last[2]! + 1}` : "1.0.0",
    });
    s.edit(" ");
  }
  return (
    <section className="controls workflow-toolbar" aria-label="Workflow toolbar">
      <button
        disabled={disabled}
        onClick={() => {
          s.setForm({ mode: "workflow", id: "", name: "", tasks: "[]", version: "1.0.0" });
          s.edit(" ");
        }}
      >
        New Workflow
      </button>
      <label>
        Workflow to run
        <select value={workflowId} disabled={locked} onChange={(e) => onSelect(e.target.value)}>
          {workflows.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
      </label>
      <button disabled={disabled || !selected} onClick={editSelected}>
        Edit workflow
      </button>
      {onAdvanced && (
        <button
          aria-expanded={advancedOpen === true}
          aria-controls={advancedOpen ? "configuration" : undefined}
          onClick={onAdvanced}
        >
          Advanced configuration
        </button>
      )}
      {children}
    </section>
  );
}
export function WorkflowEditor({
  state: s,
  configuration,
  locked,
}: {
  state: ReturnType<typeof useDefinitions>;
  configuration: HarnessConfiguration | undefined;
  locked: boolean;
}) {
  useEffect(() => {
    if (!s.client || !s.connected) return;
    let active = true;
    void s.client
      .list()
      .then((list) => {
        if (active) s.setList(list);
      })
      .catch(() => {
        if (active) s.setNotice("Saved workflow versions unavailable. Reconnect before saving.");
      });
    return () => {
      active = false;
    };
  }, [s.client, s.connected]);
  const v = (key: string) => String(s.form[key] ?? ""),
    set = (key: string, value: string | boolean) => {
      s.setForm((f) => ({ ...f, [key]: value }));
      s.setPreview(null);
      s.setReviewed(false);
      s.setNotice("");
    };
  let tasks: ConfiguredTask[] = [];
  try {
    tasks = JSON.parse(v("tasks") || "[]");
  } catch {}
  const disabled = !s.client || !s.connected || s.busy || locked;
  if (s.form.mode !== "workflow") return null;
  return (
    <section className="workflow-editor">
      {s.form.mode === "workflow" && (
        <>
          <h2>Workflow draft</h2>
          <label>
            Workflow name
            <input
              maxLength={80}
              value={v("name")}
              onChange={(e) => {
                set("name", e.target.value);
                if (!s.form.editing)
                  set(
                    "id",
                    uniqueAgentId(
                      e.target.value.slice(0, 36),
                      configuration?.workflows.map((w) => w.id) ?? [],
                    ),
                  );
              }}
            />
          </label>
          <ol className="task-sequence">
            {tasks.map((t, i) => (
              <li key={`${t.id}/${i}`}>
                <strong>{t.id}</strong> → {t.agentId}
                {t.handoffFrom && ` · receives ${t.handoffFrom}`}
                <p>{t.instruction}</p>
                <button
                  disabled={disabled}
                  onClick={() => set("tasks", JSON.stringify(tasks.filter((_, j) => j !== i)))}
                >
                  Remove draft task {t.id}
                </button>
              </li>
            ))}
          </ol>
          <form
            className="registry-form"
            aria-label="Task editor"
            onSubmit={(e) => {
              e.preventDefault();
              const last = tasks.at(-1);
              const t: ConfiguredTask = {
                id: uniqueAgentId(
                  v("taskName"),
                  tasks.map((t) => t.id),
                ),
                agentId: v("agent"),
                instruction: v("instruction"),
                input: v("input"),
                acceptanceCriteria: [
                  {
                    id: "acceptance",
                    description: "Match the independently established expected text.",
                    verifierId: "text.equals",
                    expected: v("expected"),
                    referenceId: v("reference"),
                  },
                ],
                ...(s.form.handoff && last
                  ? {
                      handoffFrom: last.id,
                      handoffContract: structuredClone(last.acceptanceCriteria),
                    }
                  : {}),
              };
              set("tasks", JSON.stringify([...tasks, t]));
            }}
          >
            <h3>Add sequential task</h3>
            <div className="development-form">
              <label>
                Task name
                <input
                  required
                  maxLength={48}
                  value={v("taskName")}
                  onChange={(e) => set("taskName", e.target.value)}
                />
              </label>
              <label>
                Assigned agent
                <select required value={v("agent")} onChange={(e) => set("agent", e.target.value)}>
                  <option value="">Choose an active agent</option>
                  {configuration?.agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Task instructions
              <textarea
                required
                maxLength={1024}
                value={v("instruction")}
                onChange={(e) => set("instruction", e.target.value)}
              />
            </label>
            <label>
              Task input
              <textarea
                maxLength={1024}
                value={v("input")}
                onChange={(e) => set("input", e.target.value)}
              />
            </label>
            <label>
              Independently expected text
              <textarea
                required
                maxLength={1024}
                value={v("expected")}
                onChange={(e) => set("expected", e.target.value)}
              />
            </label>
            <label>
              Established reference label
              <input
                required
                maxLength={128}
                value={v("reference")}
                onChange={(e) => set("reference", e.target.value)}
              />
            </label>
            <label className="approval-check">
              <input
                type="checkbox"
                checked={s.form.handoff === true}
                disabled={!tasks.length}
                onChange={(e) => set("handoff", e.target.checked)}
              />
              Receive the previous task output under its explicit handoff contract
            </label>
            <button disabled={disabled}>Add task to draft</button>
          </form>
          <p className="small muted">
            Exact-text criteria test text only, not functional correctness. Establish references
            independently; advanced numeric/schema criteria and task reordering are available in the
            advanced configuration editor.
          </p>
          <details>
            <summary>Advanced workflow metadata</summary>
            <label>
              Workflow ID
              <input value={v("id")} maxLength={39} onChange={(e) => set("id", e.target.value)} />
            </label>
            <label>
              Workflow definition version
              <input value={v("version")} onChange={(e) => set("version", e.target.value)} />
            </label>
          </details>
          <button
            className="primary"
            disabled={disabled || !tasks.length || !v("name") || !v("id")}
            onClick={() =>
              void s.action(async () => {
                const b = definitionDraft({
                  agents: configuration?.agents ?? [],
                  workflows: [
                    ...(configuration?.workflows.filter((w) => w.id !== v("id")) ?? []),
                    { id: v("id"), name: v("name"), description: "", tasks },
                  ],
                });
                b.id = `workflow-${v("id")}`;
                b.name = v("name");
                b.version = v("version");
                const text = JSON.stringify(b);
                s.edit(text);
                s.setPreview(await s.client!.preview(text, "store"));
              })
            }
          >
            Review workflow definition
          </button>
          {s.error && (
            <p role="alert" className="error-banner">
              {s.error}
            </p>
          )}
          {s.notice && <p role="status">{s.notice}</p>}
          <DefinitionReview state={s} locked={locked} />
          {s.notice.startsWith("Definition saved.") && s.text.trim() && !s.preview && (
            <button
              disabled={disabled}
              onClick={() =>
                void s.action(async () => s.setPreview(await s.client!.preview(s.text, "activate")))
              }
            >
              Review workflow activation
            </button>
          )}
        </>
      )}
    </section>
  );
}
