# Agent connections, workflows and Agent Room

Current application note: configuration is under Settings, runs under Workflows, and the optional scoped API development path is documented in [agent-assisted-development.md](agent-assisted-development.md). The original phase described below remains the default when no development host policy is installed.

Phase 3C.2 was validated and locally checkpointed as `d223971` before these changes. No push or publication is authorized. The new configuration and room layers add no runtime dependency to the core.

## Run

```sh
npm ci
npm ci --prefix command-center
npm run center
```

Open the printed loopback URL (normally `http://127.0.0.1:4173`). The package directory/scripts keep their existing names for compatibility; the interface is now THALA / Agent Room. Default workflows demonstrate verified success, rejection, and a declared human review boundary. All are explicitly offline simulations. The host-installed `offline-echo` adapter returns the configured fixture input; it does not reason about instructions. Displayed requests/responses are the actual values passed through that adapter and engine.

## Configuration

Open **Configuration → Edit agents and workflows**, edit JSON, then **Validate and save**. The server validates and durably saves it before changing active configuration. Configuration cannot change during a run. Unknown fields, accessors in library input, duplicate IDs, forward/missing handoffs, absent criteria/reference IDs, unsupported capabilities and unavailable connections fail closed. HTTP JSON rejects duplicate/reserved keys. Limits: 16 KiB configuration; 1–8 agents/workflows/tasks; up to four criteria per task; bounded text and task deadlines up to 60 seconds.

Agent fields are `id`, `name`, `role`, `instructions`, `provider`, `connectionId`, `model` and `capabilities`. Capabilities are limited to `text-output`, `handoff-input`, and `cooperative-cancellation`. The host binding must support all requested capabilities and authorize the connection. These are declarations, not proof that arbitrary host adapter code behaves correctly.

Workflow fields are `id`, `name`, `description`, and ordered `tasks`. Task fields are existing `TaskSpec` fields plus optional `pauseBefore`. Every task needs explicit deterministic acceptance criteria with human-established `referenceId`. Supported policies are exact text, explicit normalization, bounded decimal tolerances and the closed schema subset from Phase 3C.1. Every handoff requires an earlier source plus `handoffContract`. User-provided reference values remain a human trust boundary; naming a reference does not prove its correctness or semantic equivalence.

For a custom workflow, change names/IDs, add tasks in order, choose an agent and set its input/expected reference. Use `handoffFrom` and matching receiver criteria to validate incoming data. Agent instructions are composed with each task's instructions; the handoff is a separate untrusted input. Verification is always independent of reported agent success. An established schema does not make embedded free-form instructions safe to follow.

Executables, working directories, endpoints, credentials, environment and permission grants are absent from editable configuration. Codex CLI and OpenAI API appear as disabled live connections; selecting them is rejected. No filesystem access, arbitrary commands, provider calls or permission expansion is available through this application.

## Developer adapter boundary

`validateConfiguration()` checks user data against host-owned `HostConnection` definitions and a verifier registry. `configuredRegistry()` validates again and detaches definitions before constructing `AdapterAgent` bridges. `workflowPlan()` strips application-only review flags; `workflowPolicy()` establishes mandatory criteria/contracts for the engine. The core is independently usable without React, Vite or HTTP.

Implement the existing `ModelAdapter.generate(ModelRequest): Promise<ModelResponse>` contract in trusted application code. For example, a local fixture can return `{ text: request.input }` after checking `request.signal`. Register a host binding with a fixed ID/provider, `mode`, `enabled`, `permissions: 'read-only'`, supported capabilities, and `createAdapter(definition)`. The factory chooses preapproved adapter configuration; never import code or construct shell commands from JSON. Existing CLI/HTTP adapters keep their authorization and cancellation checks. A live binding additionally requires host `authorizedForLiveRequests: true`; this application never supplies it. Such a declaration does not replace owner authorization or provider permission controls.

Custom code remains trusted, not sandboxed: it can lie about capabilities, ignore cancellation or cause side effects. Developers must enforce real provider permissions, output bounds, cancellation and response normalization in their adapters. No generic autonomous tool capability was added.

## Human intervention

`pauseBefore: true` invokes a host-owned `ExecutionHooks.beforeTask` boundary inside the task/run budget, before handoff validation, reservation or agent dispatch. The UI supports Continue with an optional bounded note, or Cancel. The note is an audit annotation; it does not alter agent instructions, criteria, handoff data or permission policy. There is no verification override, free-form mid-task chat, or automatic continuation.

Continuation requires the exact room and boundary UUID, is single-use, and fails for stale, cancelled or recovered boundaries. Waiting obeys cancellation and deadlines and releases abort listeners. Default budgets are 120 seconds per run and 6 seconds per task; the human-review example explicitly allows 60 seconds on the paused task. These are cooperative deadlines, not synchronous preemption or hard return-time guarantees.

## Durable conversation and recovery

The normal launcher uses host-fixed `.state/agent-room/` through `LocalExecutionHistory`; paths are never supplied by HTTP requests. Tests use isolated temporary stores. Engine execution/verification records retain run/task/attempt identity and applied criteria/provenance. Room journals use a separate room UUID linked to the engine result and monotonic per-room sequence numbers. Entries record adapter requests/responses, actual incoming handoff content, engine events, verification reports and human notes. No invented agent-to-agent dialogue or statistics are displayed.

Room entries are flushed before publication. Invalid/missing/duplicate sequences cause explicit recovery errors. A finished room restores its conversation and result; an unfinished room is marked interrupted/error and requires reconciliation, never automatic execution or a reconstructed Continue action. Configuration revisions are durably ordered; redacted recovered configuration requires review. Each run retains its own configuration snapshot, so selecting history does not relabel old results with edited definitions. The selector lists the latest 20 rooms; all records remain on disk. Use one application writer per room store; this is not a multi-user/distributed service.

Before disk writes and browser publication, the existing sanitization policy removes known credential values and common credential patterns. Affected messages are marked Redacted. Configuration containing recognized secrets is rejected. Rendering is plain React text, never agent-supplied HTML. Redaction cannot detect every encoding or unknown secret, so keep credentials out of instructions, inputs and notes and configure host redactions as needed. Redacted evidence may require authorized source inspection to reproduce; hashes/reference labels are not authentication.

Same-origin/Host/fetch-metadata checks, header session tokens, strict CSP, bounded requests/SSE, loopback binding and fixed static assets remain. Reconnect fetches a fresh session/snapshot; it does not replay POSTs, duplicate messages or rerun work. Disconnection disables execution/continuation until explicit reconnection. The UI may show a provisional engine event before final result settlement; durable outcome/revocation rules remain authoritative.

All current room operations are host-declared repeatable offline reads, with separate logical IDs per explicit run. This deliberately enables legitimate new simulations; it does not weaken the Phase 3C.2 permanent reservation rules for non-repeatable operations. A future host with real actions must assign stable logical operation IDs and enforce reconciliation independently of room identity. No exactly-once external guarantee is claimed.

## Validation and limitations

Run `npm run typecheck`, `npm test`, `npm run center:build`, `npm run center:test`, all offline demos and `npm run benchmark:history`. Original Phase 3B/3C.1 benchmark artifacts, fixture source and reference outcomes remain pinned. Durable supplemental profiles are reported separately, never pooled into the original baseline. Known original/trusted-observer failures remain visible; benchmark exit 1 is intentional.

This phase uses a JSON editor rather than an advanced workflow designer. Conversation updates are whole snapshots and responses are final text, not token streaming. Small local histories are the intended scale: synchronous filesystem work, full journal scanning and retained run state can be slow for large histories. There is no repair wizard, retention/compaction service, live connection installer, automatic retry, durable task replay or multi-process room coordination. Existing Windows file/directory-flush, direct-child termination and POSIX best-effort process-tree limits are unchanged; no permission expansion or complete process isolation is claimed. Trusted verifiers, observers, host adapters, references and storage code remain explicit trust boundaries.

See [ACP compatibility research](acp-compatibility.md); no speculative protocol adapter was implemented.

## Verified results

Windows validation passed **308 tests**: 260 core, 21 server and 27 interface tests. Strict core/client/server type checks, production/server builds and all six offline demos passed. Browser smoke checks saved a custom agent/workflow configuration, ran it through a human boundary, independently verified completion, rejected the challenge response, cancelled before dispatch, selected history and reconnected after browser reload and server restart. The recovered conversation retained the same 30 ordered entries, with no replayed task or restored continuation. At the 390-pixel breakpoint, document width and scroll width both measured 375 CSS pixels (excluding the scrollbar), with no horizontal overflow. POSIX execution was not tested on this Windows host.

The immutable original suite remains at 9 correct acceptances, 63 correct rejections, 21/84 false acceptances, 3/12 false rejections and 24/96 overlapping operational failures. The separate durability profile retains 6 correct acceptances and 21 correct rejections with no false decisions or operational failures in 27 trials; its in-memory control retains 21 false acceptances. Prior hardening profiles still expose dishonest privileged-code counterexamples. No original fixture/reference was changed to enable the new room's strict/durable policy, and no score is pooled across profiles. The comparison command intentionally exits 1 for unresolved findings.

Machine-readable validation: `artifacts/agent-room/validation.json`. Screenshots of the final built interface: `artifacts/agent-room/conversation.jpg`, `human-review.jpg`, `narrow.jpg`, and `recovered.jpg`. They show actual offline runs, not fabricated example conversations. Source diff checks pass; known environment credential scanning found no matches. Dependency lockfiles, approved license, provider permission code, immutable baselines and original benchmark reference/fixture/scorer sources are unchanged.
