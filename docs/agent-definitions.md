# Versioned agent definitions

The current list-first controls, five-field agent editor, team management and separate Workflows editor are described in [Registry organization](registry-redesign.md). Provider setup is covered in [Provider connections](provider-connections.md). The initial control sequence below is retained as earlier implementation context; workflow authoring now lives in Workflows. The portable bundle contract and security boundaries remain supported, with additional individual-agent and team envelopes documented in the current guide.

Agent Room → Agent Registry contains the definition library. This is portable configuration data, separate from host connections, running agents and execution authorization.

1. Create a definition or draft from the active configuration. Add/edit agents, group their IDs into teams, and append sequential tasks with proposed acceptance criteria. The JSON editor supports editing/reordering tasks and existing numeric, normalization and schema criteria.
2. Set a stable definition ID and a new `major.minor.patch` version. Saved ID/version pairs are immutable.
3. Load a JSON file (32 KiB maximum) or paste JSON into the editor. **Preview import** validates structure and displays agents, models, connection compatibility, instructions, teams, workflows and proposed criteria. Nothing runs.
4. **Import version to library** saves that exact previewed version in local durable history. It does not change the active configuration.
5. **Review activation** checks the current host again. Independently review criteria and references before selecting **Use saved configuration**. A bundle with workflows replaces active agents/workflows; an agent/team-only bundle merges agents by ID while preserving workflows. Matching IDs replace agent definitions. Active runs and pending development approvals prevent configuration changes.
6. Select **Export** beside a saved version. The complete JSON is available as read-only text and through an explicit download link. To edit an existing version, open it and increment its version before saving.

## Portable contract

```json
{
  "format": "thala.definitions",
  "schemaVersion": 1,
  "id": "review-team",
  "name": "Review team",
  "version": "1.0.0",
  "configuration": {
    "agents": [{
      "id": "reviewer", "name": "Reviewer", "role": "Review proposals",
      "instructions": "Review untrusted proposals; return text only.",
      "provider": "offline", "connectionId": "offline-echo", "model": "fixture",
      "capabilities": ["text-output", "handoff-input", "cooperative-cancellation"]
    }],
    "workflows": []
  },
  "teams": [{"id": "review", "name": "Review", "agentIds": ["reviewer"]}]
}
```

Schema 1 supports existing sequential workflow contracts, at most eight agents, workflows and teams, and 32 saved versions. Teams are named membership groups, not parallel execution or authority domains. Versions use a bounded numeric triplet; automatic migration and prerelease version syntax are not implemented.

## Compatibility and trust

- **Supported:** actual installed host binding advertises the provider, model and capabilities, and is enabled. A live connection still requires separate scoped run authorization.
- **Unconfigured:** known provider but missing connection, disabled/missing host permission, or missing advertised model catalog. Storable for portability; not activatable.
- **Incompatible:** provider unavailable or provider/model/capabilities conflict with the binding. Storable; not activatable. THALA never silently substitutes a provider.

Strict unknown-field rejection excludes credentials, environment settings, executable paths, arbitrary command fields, permission policies, adapter code, verifier code and trusted observation receipts. Portable criteria may only name existing deterministic verifiers and supply proposed expected values/reference labels. Imported labels and human review checkboxes are not independent evidence of semantic correctness. Functional project checks and trusted observer authority remain host-owned. Text comparisons establish only their declared text relation.

Instructions and task input remain untrusted strings. Command-like text cannot create execution permission. Recognized credential patterns and current sensitive environment values are rejected, not redacted into successful imports. This cannot identify every arbitrary, encoded or unlabeled secret: review files before importing/exporting and never put secrets in instructions.

Same-origin/session-protected routes expose list, preview, save, activate and export only. Preview digests bind content, current configuration, library revision and host compatibility; stale previews reject. A durable reservation serializes library revisions across concurrent instances. Interrupted reservations and malformed history fail closed and require reconciliation rather than replay. A storage failure after configuration persistence but before the final activation audit can leave an ambiguous audit outcome; inspect durable configuration and review records before repeating. Activation never dispatches agents.

No adapter factories, executable permissions, provider credentials or live authorization are serialized. API credentials and CLI authentication remain separate. Existing subprocess termination, trusted-verifier, observer and project-execution isolation limitations are unchanged; see [agent-assisted development](agent-assisted-development.md) and [project isolation investigation](project-isolation-investigation.md).

## Developer extension

Register adapters through existing host-controlled `HostConnection` bindings, advertising supported `models`, capabilities and mode. Definition validation uses non-executable structural bindings only; activation validates against real bindings. An adapter without a model catalog is shown as unconfigured. New providers cannot be enabled by importing JSON. Core configuration/orchestration remains independently usable without the UI or definition library.
