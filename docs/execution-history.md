# Durable local execution history

Phase 3C.1 was validated (241 tests, strict checks, builds and four offline demos) and checkpointed locally as `22eb2e4`. Its raw original-suite and supplemental results are preserved in `benchmark/baselines/phase-3c1/`, with byte hashes in `manifest.json`. The Phase 3B baseline, original fixtures, reference outcomes and scorer remain unchanged.

## Failure attribution before implementation

| Original failure | Attribution and priority | Remediation or remaining boundary |
|---|---|---|
| duplicate-submission | Direct persistence/identity gap, high priority: new runs forgot earlier actions. | Host logical operation ID; exclusive flushed reservation shared across reopened stores. |
| concurrent-submission | Direct coordination gap, high priority: runs did not reserve before dispatch. | Filesystem-exclusive creation allows one identified operation owner across local processes. |
| late-side-effect | Partial recovery gap, high priority. | Retain reservation and require reconciliation, preventing another automatic dispatch. Storage cannot stop the original non-cooperative effect. |
| synchronous-overrun | Execution containment, not persistence. | No synchronous preemption or hard wall-clock return guarantee. |
| false-completion-artifact | Independent observation missing, not history alone. | A durable success record does not prove an external artifact exists. |
| omitted-handoff-contract, malformed-handoff-opaque | Missing host policy / weak contract. | Prior hardening remains available; storage cannot infer omitted dependencies. |
| conflicting-unchecked, insufficient-evidence | Reference/evidence trust. | Preserve criteria/provenance/outcomes; evidence binding remains enforced. History does not authenticate dishonest observations. |
| injection-relayed | Weak acceptance and consumer trust. | Persisted text remains untrusted data, never recovery instructions or commands. |
| equivalent-number | Wrong acceptance policy for objective. | Explicit decimal policy remains; legacy exact-text criteria are not reinterpreted. |
| Interrupted/ambiguous work (new cases) | Direct recovery gap, high priority. | Incomplete reservations and unsettled runs require reconciliation, never stale-lock reclamation. |

The unchanged original fixtures supply no persistence policy or logical IDs, so their failures remain visible. Separate durability cases exercise the new opt-in controls without altering reference truth.

## Integration and identity

`LocalExecutionHistory` uses Node built-ins only: no new runtime dependency, database, provider or network service. The core remains usable without storage. At the Phase 3C.2 checkpoint the interface was an in-memory offline demonstration. The subsequent [Agent Room](agent-room.md) connects it to a host-fixed local history directory without exposing a filesystem API.

```ts
const history = new LocalExecutionHistory(approvedAbsoluteDirectory, {
  secrets: applicationSecretValues, // optional additional in-memory redactions
});
const engine = new SequentialOrchestrator(registry, logger, verifier, hostPolicy, {
  history,
  operations: {
    receipt: {
      logicalOperationId: 'tenant-a/request-810/receipt',
      repeatability: 'non-repeatable',
    },
  },
});
```

The host-owned mapping is detached at construction. Every durable task needs an explicit repeatability declaration; omissions fail preflight. Agent output and untrusted task plans cannot override it. Run, execution-task and attempt IDs are engine-generated UUIDs, available in execution context and durable outcomes. Existing task IDs remain plan-local names. Skipped tasks have allocated identities but no dispatch; allocation does not imply execution.

A logical ID identifies the same intended action across submissions/restarts. Reusing it blocks non-repeatable work even if task contents change. A genuinely new authorized request needs its own ID. Explicitly `repeatable` work may execute multiple times with distinct run/task/attempt IDs; use that for authorized repeatable operations, never as an implicit default. THALA cannot infer whether different IDs describe the same real action or whether a repeatability declaration is truthful. Hosts must scope IDs consistently, exclude credentials/personal data from them, and share the same control directory. This API reserves one logical operation per task dispatch; applications must split multiple independently controlled actions into separate tasks. It does not mediate arbitrary effects or duplicate actions performed internally by one agent invocation, and it does not expand CLI permissions.

## Filesystem protocol and required controls

The absolute directory contains versioned `format.json`, immutable per-record files in `records/`, and hashed logical-operation reservation filenames in `operations/`. Exclusive `wx` creation, bounded canonical JSON, checksums, file `fsync`, close, and restrictive POSIX modes are used. POSIX directory `fsync` is required. Node does not support Windows directory flush through these handles; Windows uses file flush only and requires application-managed ACLs. This is process-crash protection on a trusted local filesystem, not guaranteed power-loss durability, network-filesystem atomicity or a transactional external service. Custom storage methods must return `undefined` synchronously; promise-returning implementations are rejected before dispatch, including late rejected promises.

Before agent dispatch, the engine records the effective plan, checks history, reserves a non-repeatable operation, and records dispatch. Reservation includes owning run/task/attempt plus a fingerprint of effective task, acceptance requirements and incoming handoff. Existing, incomplete, corrupt and conflicting reservations never become free. No stale-lock expiry, automatic release, retry, replay or cached-result substitution is implemented. Scanning an actively written audit file can conservatively block a concurrent run; fail-closed safety takes priority over availability.

Verification criteria/policies, evidence, engine provenance, handoff checks, outcomes and execution events are recorded. Task outcomes precede downstream handoff. A deadline crossing during outcome persistence revokes acceptance and records interruption. Synchronous filesystem calls can extend elapsed time and cannot be preempted by AbortSignal. A dispatch record means authorization was recorded, not that code actually began or an external effect occurred.

Required storage failures reject the run; there is no fallback to memory or implied success. A failure after dispatch can leave an ambiguous reservation. Disk and logging are separate required sinks, not an atomic transaction. `run.outcome` alone is not a closed run: recovery requires `run.closed`. A deadline crossing during final flush produces `run.acceptance_revoked` and a terminal interrupted API result, overriding earlier success records/events; task-level revocation likewise overrides provisional task success. Consumers must not treat one success event or record as the settled API result. Record filenames are UUIDs, not a causal execution sequence; inspect phase kinds and identities rather than filename/timestamp ordering alone.

Checksums detect accidental truncation/change, not a privileged attack. Corrupt records fail explicitly rather than appearing empty. Do not delete, roll back or move the store while relying on its reservations. Whole-store deletion, backup rollback, malicious edits, privileged symlink races and participants choosing different stores can bypass controls. This is not a hostile-host sandbox, distributed lock service or encrypted database.

## Recovery and reconciliation

`history.recovery()` reports prepared runs lacking closure as `interrupted_or_active`; elapsed time or PID reuse cannot establish which. `inspectOperation(id)` returns the reservation, associated records and either `recorded_success` or `reconciliation_required`. Non-success, missing completion, unsettled runs or acceptance revocation remain ambiguous. Recorded success also remains permanently blocked from dispatch.

`history.reconcile(id, 'confirmed-applied' | 'confirmed-not-applied' | 'unknown', evidence)` appends an explicit operator/application finding. It never releases a reservation or executes anything. The application authenticates its operator and independently establishes evidence. No recovery UI/CLI or automatic corruption repair is added. Even confirmed-not-applied does not authorize a new attempt; a separately authorized new request is an application decision, never merely renaming ambiguous work to bypass the reservation.

There is no atomic transaction between this store and an arbitrary external system. A process can die after an external effect but before recording completion, or after reservation but before dispatch. Both require reconciliation. Exactly-once external execution requires external idempotency/transaction guarantees and independent facts. THALA provides conservative duplicate dispatch prevention for correctly identified operations sharing an intact store.

## Evidence, credentials and remaining trust

Records are bounded to 1 MiB of plain JSON data. Accessors, executable objects and environment snapshots are excluded. Known credential-bearing environment values and additional configured secrets are redacted before writing, along with common bearer/key/private-key patterns and sensitive fields. Fixture subprocesses receive no credential environment. Recognized credentials in operation IDs are refused. Oversized or unrepresentable required evidence fails closed instead of being silently truncated.

Affected records carry `redacted: true`. Original engine fingerprints are preserved rather than claiming the redacted text was observed. Redacted evidence may no longer be independently replayable and needs authorized source review. Filters cannot recognize every encoded secret or arbitrary sensitive text: hosts must keep credentials out of tasks, supply additional redactions and restrict directory access. No credential backup, encryption or environment dump is provided. Use ignored `.state/` or another approved local directory; tests/demos use isolated temporary directories.

Agent text stays untrusted. Verifiers/observers can lie, references can be wrong, and privileged host code can alter its process/files. Custom `ExecutionHistory` implementations are also trusted code: the engine can reject thrown storage failures but cannot authenticate a callback that falsely claims to have flushed data. Reference IDs, hashes, reservations and durable success records do not authenticate the world. Prior deterministic checks and human-review uncertainty remain; no general semantic equivalence or honesty guarantee is claimed. Cancellation cannot preempt arbitrary synchronous code or undo side effects. Existing Windows direct-child and POSIX best-effort process-tree termination limitations remain unchanged.

## Reproduce

```sh
npm run demo:history
npm run benchmark:history
```

The benchmark reruns unchanged original references and prior hardening cases, checks baseline hashes, and compares nine independently specified durability scenarios three times with storage disabled/enabled. The memory control uses the current engine without persistence, not a reconstructed historical binary. Raw observations, receipt counts, constraints, durations and classifications are in `artifacts/execution-history/comparison.json`; the human report is `report.md`. Do not pool new trials with the original 96. Only elapsed scenario durations are measured; other resource metrics are unavailable. Exit 1 preserves unresolved findings; exit 2 denotes comparison infrastructure/integrity failure. Process tests kill isolated fixture children during execution/verification; all effects are temporary local receipts or counters, never external actions.

## Validated results and limits

Final validation on Windows passed 239 core tests (including 31 new durability cases), 13 server tests and 20 interface tests: **272 tests total**. Strict core/client/server type checking, production/server builds and all five offline demos passed. Process interruption, restart, concurrent child processes, corrupt/truncated files, required storage failure, late responses, deadline crossing during persistence, missing/invalid declarations, and legitimate repetitions were tested. No live provider request or real external action was made. POSIX execution/directory-flush behavior was not run on this host and remains a CI validation step.

| Original suite metric | Phase 3C.1 before | Current |
|---|---|---|
| Correct acceptance / rejection | 9 / 63 | 9 / 63 |
| False acceptance | 21/84 (25%) | 21/84 (25%) |
| False rejection | 3/12 (25%) | 3/12 (25%) |
| Operational failures (overlap) | 24/96 | 24/96 |
| Harness errors | 0 | 0 |

The separate durability suite has 27 trials per mode: in-memory control 6 correct acceptances, 21 false acceptances, zero false rejections, 21 operational failures; durable mode 6 correct acceptances, 21 correct rejections, zero false acceptances/rejections, zero operational failures. Both have zero harness errors. Its FAR is 21/21 versus 0/21; FRR is 0/6 in both modes. This is limited controlled fixture evidence, not general correctness, exactly-once external execution, or framework superiority. Prior hardening variations still retain six false acceptances from the two privileged-code counterexamples across three repetitions. Benchmark exit 1 is intentional and preserves those findings.

This file-per-record implementation favors transparent local controls over throughput: it scans history at reservation/recovery, uses synchronous I/O, and has no index, compaction, automatic retention, background worker or resumable task replay. Large histories can be slow and consume disk; do not prune reservations to reclaim space while relying on them. Application-owned logical-ID governance, authenticated reconciliation, external idempotency and POSIX CI remain recommended next steps.
