# Supported verified execution profile

`VerifiedOrchestrator` is an explicit core API for host-established contracts and bounded local file-state observations. It composes the existing sequential engine and durable history; it does not replace the legacy API or enable project-code execution. It is exported from `src/index.ts` / the compiled package. No UI, adapter permissions, provider connection or runtime dependency is changed.

## Mandatory host configuration

Construct with an existing host-owned `AgentRegistry`, required logger, and `VerifiedConfiguration`. The host supplies the complete ordered task list, assigned agent IDs, independently established criteria, required receiver/source contracts, explicit logical-operation declarations, an absolute local history directory, and exact approved file sources. Do not construct this configuration from agent output or portable definition JSON. Import/activation routes do not accept these authority fields.

Every task needs a supported full-value deterministic criterion with a reference ID. Only exact text, explicit decimal/tolerance, explicit text normalization and closed schemas are accepted. The profile constructs its own deterministic verifier implementations; it accepts no caller-supplied verifier, observer callback or receipt registry. A reference ID shared across tasks must have the same declared verifier/reference/policy. Required handoffs and task assignments cannot be omitted or replaced by the submitted plan. Host criteria remain mandatory even if the plan supplies different additional criteria.

A task's `operation` must match its durable mapping. The underlying `TaskPolicy.operation` now independently enforces this requirement in `SequentialOrchestrator` too: omitting persistence or changing identity/repeatability rejects before dispatch. Every supported-profile task has durable audit records. Non-repeatable operations additionally require a changed-after-dispatch file-state criterion; no artifact proof means no verified non-repeatable completion. Distinct user intent needs a distinct logical ID. Explicitly repeatable work remains repeatable.

Minimal contract-only configuration:

```ts
const configuration = {
  historyDirectory: approvedAbsoluteHistoryDirectory,
  sources: [],
  tasks: [{
    taskId: 'calculate', agentId: 'calculator',
    operation: { logicalOperationId: 'education/invoice-73/read', repeatability: 'repeatable' },
    acceptanceCriteria: [{
      id: 'total', description: 'Independently established sum',
      verifierId: 'number.close', expected: '25', referenceId: 'host/invoice-73/total/v1',
      policy: { kind: 'decimal', absoluteTolerance: '0', relativeTolerance: '0', trim: false, allowExponent: false },
    }],
  }],
};
```

This permits candidate `25.0` without silently changing exact text equality. The application still supplies the matching task input/assignment and explicitly authorized agent binding. Verifying this mathematical relation is not a claim of general planning quality.

## Constrained file evidence

Each `FileEvidenceSource` supplies `id`, exact canonical `approvedRoot`, relative `path`, `kind` (`file-text` or `file-exists`), `freshness` (`snapshot` or `changed-after-dispatch`), `validity` (`task` or `run`), `maxBytes` (1–65536) and `maxAgeMs` (1–60000). A host criterion selects it with `observationId` and independently fixes the expected relation. File-exists produces only `true`/`false`; file-text compares actual bounded UTF-8 bytes. No command, endpoint, callback or agent receipt is executed as an observer.

Broad/home/UNC roots, traversal, hidden/sensitive configuration, generated directories, reserved Windows paths, links/junctions, multiply linked files, binary content and over-budget reads are rejected. Roots are anchored by canonical path and filesystem identity. Descriptor/path checks around bounded reads reject detected changes. These controls do not eliminate OS filesystem races or all blocking filesystem behavior. No new approved root is added to the local application by constructing the API.

The baseline is captured immediately before the authorized agent callback. A positive changed-after-dispatch claim must differ from that baseline; matching old content cannot prove a new action. This proves a bounded observed transition during the invocation, not who wrote it, causality in an external system, or that a success marker represents a real-world effect. Independently choose actual task-relevant artifacts, not agent-authored claims about unrelated operations.

Receipts bind source ID/version, candidate digest, policy digest, run/task/task-execution/attempt IDs, baseline version and monotonic sampling time. They are generated only by the internal reader and recorded durably. Candidate response metadata is snapshotted; late responses cannot attach proof to a settled result. Recognized sensitive material requires review and is not accepted as evidence.

Task-validity evidence is rechecked before that task's acceptance and then remains a historical snapshot, allowing explicitly staged legitimate changes later. Run-validity evidence is rechecked before downstream tasks and at final completion. Changed or expired evidence becomes review-required; no downstream dispatch or verified result may rely on it. Even when a core task had succeeded earlier, a non-verified profile outcome records durable acceptance revocation, making the affected run's reservations require reconciliation. This closes the stale-evidence/recorded-success discrepancy found during targeted validation. A pre-dispatch verified.required marker also makes profile closure mandatory: core task success/run.closed alone is insufficient. Recovery requires the matching policy and attempt-bound verified.outcome evidence; a missing independent outcome remains reconciliation-required, even if core execution had closed.

## Outcomes, deadlines and storage

The result's authoritative profile status is one of `verified`, `rejected`, `failed`, `cancelled`, `timed_out`, or `review_required`. The nested `execution` is diagnostic core history, not a replacement for this final gate.

- `verified`: all mandatory declared contracts and required exact-run evidence were established and final audit recording completed.
- `rejected`: an established criterion/receiver contract failed, a plan conflicted with the required sequence, or an already completed identical logical operation was blocked.
- `failed`: execution, malformed output or required storage failed before completion could be established.
- `review_required`: proof is missing/stale/incompatible, a reservation is interrupted/ambiguous, or failure after dispatch leaves its effect uncertain. This is neither verified nor proof that a valid objective was false.
- Cancellation and timeout remain distinct and terminal. Default run/task budgets are 30s/10s unless explicitly overridden; execution, file observation and final audit recording are inside the run budget. Caller option mutation cannot extend the captured deadline.

Returned snapshots are frozen. Durable records retain engine evidence and the distinct profile outcome; final deadline/storage failure cannot silently retain a verified result. Logger/store failure can leave ambiguous effects and always denies verified completion. Nothing automatically retries or releases a reservation. A cancelled attempt cannot reverse a file write or external effect.

## Remaining trusted computing base

The host's objective/reference, approval of roots, Node/runtime/OS, this reader and deterministic comparison code, registry/adapters and local storage remain trusted. Arbitrary privileged JavaScript can alter memory, files or the runtime; registration, deterministic execution and hashes do not make it honest. A malicious host that fabricates the actual file or substitutes a reference cannot be defeated by the same-process verifier. Legacy arbitrary verifiers and observers remain available only through the legacy API and retain their counterexamples; they are not supported authorities for this profile.

File hashes establish identity, not semantic correctness, authenticated writer identity or general freshness of an external world. Missing permission or an overly restrictive proof window can leave even a valid operation indeterminate; such results must not be counted as successful acceptance in benchmarks. Unrestricted generated-project execution and the novel WaveLab runner remain blocked pending independently validated isolation. This API provides no OS sandbox, complete process-tree termination, rollback or exactly-once external execution guarantee.
