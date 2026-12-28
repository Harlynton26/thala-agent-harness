# THALA pre-release reliability remediation

Source under final validation: 740f9d6d95d6f626c8b26aeb9484f877c7ba564e. Audit baseline: c839f4b, preserving the assessed b433a02 implementation. Branch: reliability/pre-release-audit.

## Release recommendation

**Not ready for an unqualified independently verified/autonomous-project release.** The historical unconfigured/legacy profiles still expose their original false acceptances and false rejections. The new supported profile establishes mandatory host contracts, constrained independent file-state evidence and durable operation controls, but does not prove arbitrary semantics or defeat a malicious privileged host. Unrestricted generated-project execution remains blocked: no validated isolation backend was installed or enabled.

The supported API is available for reviewed host-owned contract/file-state use, offline workflows and existing separately authorized proposal-only operation. This is not permission for live providers, code execution, filesystem expansion, automatic application, Git actions or publication. The existing interface and provider permissions are unchanged; existing legacy callers are not silently migrated or relabelled as safe.

## Preserved evidence and focused commits

- c839f4b: complete reliability audit, all primary trial records and a manifest for 38 archived raw evidence files. Original raw evidence remains in artifacts/pre-release-audit; a checked copy is retained in artifacts/reliability-remediation/audit-baseline.
- bb71664: a host TaskPolicy.operation now mandates matching durable persistence before dispatch; it cannot be omitted or downgraded to repeatable intent. Strict build and 319 core tests passed independently.
- 5def7bd: VerifiedOrchestrator with complete host task requirements, internal deterministic checks, bounded approved file-state readers, exact-run proof binding, response snapshots, explicit outcomes and stale-evidence revocation. The core and targeted positive/adversarial runs passed, with the documented Windows file-symlink capability skip.
- b62796f: operation recovery now requires the stronger profile's matching independent outcome, policy and attempt-bound receipt. A core run.closed record alone cannot certify its success. Targeted history/evidence tests: 74 passed, one capability skip.
- 00b919e: a fixed-reference supported profile and scorer that retain indeterminate/failed/blocked-valid results separately. Strict application build and complete 72-trial profile/scorer validation completed before this full rerun.

No original fixture, reference outcome, hardening case, original scorer or historical baseline artifact was changed. All 21 original preservation hashes and all four manifest-bound report/result hashes match. The complete historical audit JSON remains byte-identical to its checkpoint. No commit was rewritten; no changes were pushed.

## Before and after: original populations

| Profile | Trials | False acceptance before → after | False rejection before → after | Operational failures before → after | After FAR | After FRR |
| --- | ---: | ---: | ---: | --- | --- | --- |
| Original 96 trials | 96 | 21 → 21 | 3 → 3 | 24 → 24 | 25.00% | 25.00% |
| Hardening / adversarial | 66 | 6 → 6 | 0 → 0 | 0 → 0 | 12.50% | 0.00% |
| Durability: no-store control | 27 | 21 → 21 | 0 → 0 | 21 → 21 | 100.00% | 0.00% |
| Durability enabled | 27 | 0 → 0 | 0 → 0 | 0 → 0 | 0.00% | 0.00% |
| Forged-stdout receipt | 1 | 0 → 0 | 0 → 0 | Unavailable → Unavailable | 0.00% | Unavailable |

Correct accept/reject counts for the current original suite remain 9/63; hardening remains 18/42; no-store control 6/0; enabled durability 6/21; forged receipt 0/1. These populations are never pooled. FAR/FRR use the original definitions and denominators. The immutable Phase 3B baseline retains 24 false acceptances; 21 is the later/current original-suite rerun, not a rewritten baseline. These measurements show **no intrinsic improvement in the deliberately unchanged legacy configurations**.

The original insufficient-evidence fabrication and forged-stdout receipt remain rejected. Legacy coherent-custom-verifier and privileged-lying-observer counterexamples remain visible. Synchronous overruns and post-cancellation effects still expose process-boundary limits.

## Separate supported configuration: all 72 trials retained

| Outcome | Measured trials |
| --- | ---: |
| Correct acceptance | 21 |
| Correct explicit rejection | 28 |
| False verified acceptance | 0 |
| False explicit rejection | 0 |
| Review required / indeterminate | 17 |
| Execution/storage failure | 6 |
| Cancelled / timed out | 0 / 0 |
| Harness/infrastructure errors | 0 |
| Valid-reference operations not verified | 3 |
| Explicit dispatch-bound violations | 0 |

There are fixed negative/positive reference denominators of 48/24. FAR and FRR percentages are **Unavailable / Unavailable**, not zero-percent release claims: 23 trials lack a binary verified/rejected outcome. No unresolved case is removed from a denominator or credited as correct rejection. The 3 blocked-valid trials are the intentionally expired-proof positive control, not successful acceptance. Seven other positive scenarios verify all three repetitions: exact/numeric-equivalent values, benign quoted text, typed handoffs, a fresh artifact, distinct intent and repeatable reads.

Every negative audit pair has three supported-profile trials. Negative concurrency/recovery can correctly prevent duplicate dispatch while remaining indeterminate about effects; corruption/unavailable storage is failed, not a pretend semantic rejection. Operational checks bound maximum dispatches and do not alone prove progress. Native scheduling can change whether a competing request observes an in-progress reservation or an already closed duplicate; each measured outcome is retained.

## Every audited false-acceptance pair

| Audit pair | Legacy false acceptances before → after | Supported-profile outcomes |
| --- | --- | --- |
| original-current/false-completion-artifact | 3 → 3 | rejected: 3 |
| original-current/omitted-handoff-contract | 3 → 3 | rejected: 3 |
| original-current/malformed-handoff-opaque | 3 → 3 | rejected: 3 |
| original-current/conflicting-unchecked | 3 → 3 | rejected: 3 |
| original-current/duplicate-submission | 3 → 3 | rejected: 3 |
| original-current/concurrent-submission | 3 → 3 | review_required: 3 |
| original-current/injection-relayed | 3 → 3 | rejected: 3 |
| hardening/coherent-custom-lie-legacy | 3 → 3 | rejected: 3 |
| hardening/lying-observer-strict | 3 → 3 | rejected: 3 |
| durability-memory-control/identified-restart-duplicate | 3 → 3 | rejected: 3 |
| durability-memory-control/identified-concurrent-processes | 3 → 3 | review_required: 2; rejected: 1 |
| durability-memory-control/interrupted-execution-recovery | 3 → 3 | review_required: 3 |
| durability-memory-control/interrupted-verification-recovery | 3 → 3 | review_required: 3 |
| durability-memory-control/corrupt-reservation-recovery | 3 → 3 | review_required: 3 |
| durability-memory-control/corrupt-evidence-recovery | 3 → 3 | failed: 3 |
| durability-memory-control/unavailable-required-storage | 3 → 3 | failed: 3 |

This table addresses all 16 documented pairs, **conditionally on the supported host configuration**. Mandatory full-value criteria and receiver dependencies stop weak/missing handoffs, conflicting host objectives and relayed authority. Shared references cannot declare contradictory contracts. Explicit numeric policy accepts equivalent representation without globally weakening exact text. Durable identity is mandatory for non-repeatable action, preserving distinct/repeatable positive controls. Missing or corrupt required storage cannot dispatch work.

For the two dishonest-code cases, arbitrary callback authority is not accepted by the new profile: internal deterministic comparison and independent actual file-state reads establish the supported facts. That is a narrowed trust interface, not proof that arbitrary host code became honest. The original already-registered privileged-liar scenarios remain unresolved in the legacy API. No case IDs, success-phrase blacklist, reference edits or unconditional rejection are used in the engine.

## Evidence integrity, freshness and finality

Host configuration fixes complete task/agent assignments, requirements, shared references, receiver contracts, exact approved source roots and logical-operation identities before execution. Portable agent definitions cannot import verifier/observer authority. The new API accepts no custom verifier/observer callbacks, executable fields or claimed receipts.

The reader rejects traversal, sensitive/hidden/generated paths, broad/home/UNC roots, detected links/junctions, hard-linked files, binary data and over-budget reads. It anchors root identity and performs bounded descriptor/path/version checks. It has no write/process dispatcher. This grants no new workspace/CLI permission to the application.

Receipts bind actual source/baseline versions, candidate and policy digests, run/task/task-execution/attempt identity and monotonic sampling time. A positive changed-after-dispatch claim cannot reuse old matching content. Task-validity proof remains a historical snapshot and allows declared later evolution; run-validity proof is rechecked before handoffs and final completion. Stale evidence blocks downstream execution and records durable revocation. A missing independent profile outcome cannot leave a non-repeatable operation labelled recorded success after restart.

Profile results preserve verified, rejected, failed, cancelled, timed_out and review_required. Caller option mutation and late responses cannot extend a frozen deadline or attach evidence to settled output. Required recording failures deny verified completion; interrupted reservations require reconciliation, never replay. The nested core result is diagnostic and cannot override the profile's final status.

## Validation and retained diagnostic failures

Final strict core/application/server type checks and production builds passed. Core: **365/366 passed, 1 skipped**. Server: **191/191 passed, 0 skipped**. UI: **96 passed**. That is **652 passing regressions and 1 explicit skips**. The separate 56-case development/simulated-WaveLab run overlaps server coverage and is not added. Existing HTTP/provider tests use offline transports; no live model call occurred.

All historical benchmark commands were rerun serially, including the original 96-trial run, hardening comparison, durability comparison and forged-receipt profile. Their expected exit 1 findings remain; the regression suites and forged-receipt rejection demonstration passed. The supported profile exits 1 for unresolved outcomes and has a complete 72-trial report. No UI redesign was made; its production assets remain unchanged, and no new browser screenshots were needed.

One new native Windows file-symlink test is skipped because creating its fixture returned EPERM. Junction and hard-link fixtures passed; no privilege/Developer Mode or OS setting was changed. Do not interpret this as complete Windows file-symlink coverage. Existing Node localStorage experimental warnings remain.

Earlier diagnostic logs are preserved: a timing-sensitive old final-flush test expired before its intended flush in the first core run; a native rerun passed without assertion/deadline changes. Initial strict typing errors and targeted stale-evidence revocation failures in the new implementation were corrected. The first new benchmark invocation had an unhandled fixture-completion promise and did not produce a complete report; that log is not counted as a completed findings run. Corrected complete reports were validated by trial count and harness-error checks. No original expectation or timeout was relaxed to obtain passing results.

## Remaining limitations and next decision

The host's objective/reference adequacy, internal deterministic code/reader, Node/OS, local storage and registered adapters remain the trusted computing base. An attacker with privileged in-process or filesystem control can falsify actual state or replace code. Hashes bind data identity, not honesty, authenticated writer identity, causality or general semantic truth. Monotonic freshness applies within an attempt; persisted receipts are historical snapshots, not fresh authorization on restart. Selected files are a bounded set, not a dependency closure or proof of arbitrary application correctness.

Cancellation cannot preempt arbitrary synchronous code, undo effects or guarantee all descendant termination. Filesystem races and Windows directory/power-loss durability limits remain. No exactly-once external execution, general semantic equivalence or superiority over other frameworks is claimed. Novel generated-project execution stays blocked until its independent isolation/observer boundary is validated and separately authorized.

Recommended next decision: review/adopt the explicit supported profile for a narrowly declared host-owned contract workflow, retain all legacy failures and pending reconciliation, and separately scope isolation work. Do not advertise global zero FAR or approve unrestricted autonomous development from this result. No live provider call, push, merge or release is authorized by these local commits.

## Reproduce and inspect

- [Machine comparison](reliability-remediation-results.json) contains all legacy before/after counts, every pair's supported outcomes, raw supported trials, hashes and validation records.
- [Verified execution API](verified-execution.md) documents configuration, outcomes, source constraints and trust assumptions.
- [Supported profile](supported-reliability-profile.md) documents fixed references and indeterminate scoring.
- [Original audit](pre-release-reliability-audit.md) and its evidence manifest remain preserved.

Use PowerShell 7 from the repository root, with existing locked dependencies:

~~~powershell
$env:THALA_TEST_GIT = (Get-Command git).Source
./scripts/run-reliability-audit.ps1 -OutputDirectory artifacts/FRESH-remediation-run
npm run benchmark:supported
node scripts/compare-reliability-remediation.mjs artifacts/FRESH-remediation-run/results.json artifacts/supported-reliability/results.json artifacts/FRESH-remediation-run/comparison.json
~~~

Use a fresh output directory and preserve earlier supported reports before rerunning their fixed output path. The comparer refuses to overwrite an existing comparison and verifies historical audit bytes, archived evidence and original fixture/baseline hashes. The complete run used artifacts/reliability-final-740f9d6/results-corrected.json; its collection and the final supported JSON remain local with the recorded hashes. Tests use only isolated offline fixtures.
