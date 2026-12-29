import type { useDefinitions } from "./Definitions.js";
export function DefinitionReview({
  state: s,
  locked,
}: {
  state: ReturnType<typeof useDefinitions>;
  locked: boolean;
}) {
  const p = s.preview;
  if (!p) return null;
  const disabled = s.busy || !s.connected || !s.client;
  return (
    <section className="definition-review" aria-label="Definition preview">
      <h2>{p.mode === "store" ? "Import preview" : "Activation preview"}</h2>
      <p>
        <strong>{p.bundle.name}</strong> · {p.bundle.version} ·{" "}
        {p.bundle.configuration.agents.length} agents · {p.bundle.teams.length} teams ·{" "}
        {p.bundle.configuration.workflows.length} workflows
      </p>
      <ul>
        {p.compatibility.map((c) => (
          <li key={c.agentId}>
            <strong>
              {c.agentId}: {c.status}
            </strong>
            <p>{c.reason}</p>
          </li>
        ))}
      </ul>
      {p.bundle.teams.map((t) => (
        <p key={t.id}>
          {t.name}: {t.agentIds.join(", ")}
        </p>
      ))}
      {p.bundle.configuration.workflows.map((w) => (
        <details key={w.id}>
          <summary>
            {w.name} · {w.tasks.length} tasks
          </summary>
          <ol>
            {w.tasks.map((t) => (
              <li key={t.id}>
                {t.id} → {t.agentId}
                {t.handoffFrom && ` · handoff from ${t.handoffFrom}`}
                <pre>{JSON.stringify(t.acceptanceCriteria, null, 2)}</pre>
              </li>
            ))}
          </ol>
        </details>
      ))}
      <p className="notice">
        Definitions are untrusted data. Proposed criteria and reference labels are not verification
        evidence. Importing grants no credentials, commands, runtime permissions or live execution.
      </p>
      <details>
        <summary>Exact definition, instructions and proposed criteria</summary>
        <pre>{JSON.stringify(p.bundle, null, 2)}</pre>
      </details>
      {p.mode === "store" ? (
        <>
          <p>Save this immutable version only. Active agents and workflows stay unchanged.</p>
          <button
            className="primary"
            disabled={disabled}
            onClick={() =>
              void s.action(async () => {
                s.setList(await s.client!.save(s.text, p.digest));
                s.setPreview(null);
                s.setNotice(
                  "Definition saved. Review activation separately; no agents were started.",
                );
              })
            }
          >
            Save definition
          </button>
        </>
      ) : (
        <>
          <p>
            {p.replacesConfiguration
              ? "Replace the active agents and workflows."
              : "Merge these agents; matching IDs replace active definitions. Existing workflows remain."}{" "}
            No run starts.
          </p>
          {!p.stored && <p>Save this exact version before activation.</p>}
          <label className="approval-check">
            <input
              type="checkbox"
              checked={s.reviewed}
              onChange={(e) => s.setReviewed(e.target.checked)}
            />
            I independently reviewed these proposed criteria, references and configuration changes.
          </label>
          <button
            className="primary"
            disabled={
              disabled ||
              locked ||
              !s.reviewed ||
              !p.stored ||
              p.compatibility.some((c) => c.status !== "supported")
            }
            onClick={() =>
              void s.action(async () => {
                await s.client!.activate(s.text, p.digest, true);
                s.setPreview(null);
                s.setNotice(
                  "Configuration activated. Assign agents in Workflows. No run or live request was started.",
                );
              })
            }
          >
            Activate reviewed definition
          </button>
        </>
      )}
    </section>
  );
}
