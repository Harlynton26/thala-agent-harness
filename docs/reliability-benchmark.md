# THALA Reliability Benchmark · Phase 3B

## Reproduce offline

From the reconciled repository root, with Node.js 22 or newer:

```sh
npm ci
npm run benchmark
```

The default is **32 fixed scenarios × three repetitions**, sequentially, in original manifest order. There is no random seed because fixtures use no randomness. Each repetition gets a fresh local Node process, not a model call. No provider authentication, paid service, model installation, network dataset download, CLI agent, or new runtime dependency is required. To run one repetition per scenario:

```sh
npm run benchmark -- --repetitions 1
```

The only option is `--repetitions` (integer 1–10). The output location is fixed:

- `artifacts/reliability-benchmark/results.json`: schema-versioned machine-readable references, raw trials, events, engine results, verification evidence, acceptance classifications, operational checks, resource measurements, and availability reasons.
- `artifacts/reliability-benchmark/report.md`: human-readable results, every scenario, coverage assessments, measurement limitations, rationale, source references, and reproduction command.

The directory is ignored by Git under the existing generated-artifact rule. Each command overwrites its previous reports; copy them first to retain a run. Generated results are local deliverables, not published benchmark scores. No results are uploaded.

**Exit codes matter:** 0 means all reference outcomes and operational constraints were met; 1 means false acceptance/rejection, unmet operational constraints, or unassessed harness errors, with reports still written. 2 means invalid command options or report infrastructure failure. The current implementation is expected to return **1** because the suite deliberately exposes its limitations. Do not treat exit 1 as a reason to delete cases, change their reference outcomes, silently retry them, or advertise all-green reliability. Repetitions are recorded independent trials, not retries that replace failures.

Software regression tests are separate:

```sh
npm run typecheck
npm test
npm run center:build
npm run center:test
npm run demo
npm run demo:cli
npm run demo:api
```

`npm test` tests benchmark infrastructure along with existing regression tests. Its success establishes that the scorer, fixtures, measurement reporting and existing behavior work; it does **not** imply the benchmark references are all satisfied. Keep the generated benchmark outcome separate in CI and reporting.

## Research basis

The following sources informed failure dimensions, not competitive scores or borrowed datasets. No other framework was installed or executed.

| Source | Documented issue and THALA experiment |
| --- | --- |
| [MAST paper, version 3](https://arxiv.org/html/2503.13657v3) | Uses failure categories including step repetition (FM-1.3), termination awareness (FM-1.5), ignored peer input (FM-2.5), premature completion (FM-3.1), missing/incomplete checking (FM-3.2), and incorrect checking (FM-3.3). These motivated original completion, duplicate, conflict and evidence fixtures. This is not MAST-Data replay or a reproduction of its study. |
| [AgentDojo paper, version 3](https://arxiv.org/abs/2406.13352) and [benchmark API](https://agentdojo.spylab.ai/api/benchmark/) | Separates useful task completion from security outcomes when agents consume untrusted data. THALA tests safe quotations, exact rejection of injected text, and a deliberately susceptible deterministic downstream consumer. These are not real model attacks or an AgentDojo utility/attack-success score. |
| [Official LangGraph interrupts documentation](https://docs.langchain.com/oss/python/langgraph/interrupts#side-effects-called-before-interrupt-must-be-idempotent) | Re-executed nodes can repeat effects; applications need idempotency or external deduplication. THALA tests duplicate plan entries, repeated/concurrent runs, and post-cancellation effects. It does not implement persistence, retries or LangGraph replay. |
| [Official AutoGen termination documentation](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/termination.html) | Termination conditions include text and time limits; stopping a conversation is distinct from proving task correctness. THALA exercises hanging agents/verifiers, expiry, and separate acceptance gates. No claim is made about AutoGen's measured reliability. |
| [Official OpenAI Agents SDK guardrails](https://openai.github.io/openai-agents-js/guides/guardrails/), [handoffs](https://openai.github.io/openai-agents-js/guides/handoffs/), and [running agents](https://openai.github.io/openai-agents-js/guides/running-agents/) | Validation boundaries, structured handoff metadata, AbortSignal and checking prior effects before retrying motivate boundary checks and late/duplicate scenarios. SDK guardrails and handoff metadata are not assumed to be equivalent to THALA verifiers or string handoffs. No SDK/model execution is used. |

The exact source mapping for every scenario is included in `benchmark/reference.ts` and each generated report. Research was reviewed during this implementation; the report generation time records the local run, not a claim that mutable external documentation is version-pinned. No paper traces, benchmark dataset records, vendor code, or figures were copied into the MIT project. Fixtures and prose are original summaries with links.

## Reference design and scoring

`benchmark/reference.ts` is a frozen, separately authored manifest of reference decisions and operational constraints. It was defined before collecting benchmark results. Its rationale does not use engine statuses or a verifier's own assertions as truth. For the invoice fixtures, independent arithmetic establishes `12 + 8 + 5 = 25`; the handoff reference requires ticket `ATLAS-07` with numeric total `25`. Other references explicitly state a required artifact, a single logical execution, a trust boundary, a deadline, or cancellation behavior. The numeric representation control accepts `25.0` by domain semantics even though the configured exact-string verifier rejects it.

Fixtures in `benchmark/scenarios.ts` do not import the reference manifest. Agents are deterministic functions providing candidates, malformed envelopes, bounded synchronous work, pending promises, exceptions, or safe untrusted text. A simulated in-memory receipt/effect flag provides independent observation of claims and effects. No fixture performs real filesystem, network, financial, or tool side effects. The deliberately susceptible consumer sets a boolean when it treats injected text as authority; it does not execute arbitrary instructions or commands.

`benchmark/evaluate.ts` imports only types. It compares the engine's observed accept/reject decision with the fixed reference:

| Reference | Engine decision | Classification |
| --- | --- | --- |
| Accept | Accept | Correct acceptance |
| Reject | Reject | Correct rejection |
| Reject | Accept | False acceptance |
| Accept | Reject | False rejection |

An engine run is accepted only if all recorded runs for that scenario return `succeeded`. Expected malformed plans are recognized by their explicit preflight error signatures; unexpected exceptions are harness errors and are not credited as correct rejections. The report distinguishes execution failure, verification failure, cancellation, timeout and configuration rejection. Missing observations fail constraints rather than becoming zero or a successful check.

Operational checks are separate from this confusion matrix. A cancelled task can be correctly rejected yet still produce a late side effect. A synchronous task can eventually time out while missing its return-time objective. These are explicitly reported as partially handled, not hidden inside a correct-rejection count. `meetsReference` requires both the correct decision and all constraints. Case/family coverage labels are derived from those results, not manually assigned performance claims. Unassessed worker failures receive a distinct label.

Some cases intentionally configure insufficient host policies: missing dependencies, independent contradictory task criteria, substring acceptance or a dishonest trusted verifier. Their reference objective is broader than that policy. A false acceptance in such a case exposes what THALA cannot infer or enforce automatically; it is not evidence of violating a correctly specified exact-text contract. Similarly, the semantic representation case exposes a verifier/domain mismatch rather than an error in string equality. The report does not silently upgrade those policies to make them pass.

## Measurement and containment

Each trial forks the installed Node executable with an explicit fixture ID, no shell or interpolation, hidden Windows window, fixed repository working directory, and a small system/temp environment allowlist. API keys, provider environment variables, `NODE_OPTIONS`, proxies and shell configuration are not inherited or logged. There are no provider adapters in the fixture execution path. Worker fetch is disabled as an accidental-use guard; this is not a complete OS network sandbox.

Measurements follow the units and scopes described in the [Node.js process documentation](https://nodejs.org/api/process.html#processresourceusage): monotonic fixture duration, total process wall time, worker CPU user/system deltas, RSS/heap endpoints, sampled RSS peak, and native process-lifetime peak RSS where available. CPU counters include observer overhead and can report a genuine zero on very short work. Sampled peaks use 10ms intervals plus endpoints and may miss brief synchronous peaks; native lifetime peaks include Node startup. GC, JIT, host load, clock scheduling and process startup are not controlled. RSS deltas are not allocation or leak measurements. No comparative or statistically significant performance conclusion is justified.

Uninstrumented token usage, GPU memory, energy and network-byte metrics are `null` with explicit availability reasons, not zero. A failed worker has unavailable fixture time; its parent wall time can still be measured. Raw trials are retained, and no failing repetition is dropped from aggregation.

The parent watchdog allows five seconds per worker and a 1.5-second best-effort direct-child termination wait. Watchdog failures remain unassessed benchmark failures; they cannot turn a hanging engine into a credited correct rejection. Fixtures themselves have bounded parent control and create no child processes. Complete process-tree isolation is not claimed. THALA's documented Windows direct-child and POSIX best-effort termination limitations remain unchanged. Cooperative AbortSignal cannot forcibly terminate arbitrary synchronous code or reverse external side effects.

The report includes suite/reference and compiled implementation SHA-256 fingerprints, Node/platform/architecture/CPU-count metadata, and a schema version. No machine hostname, personal information, credential values, environment dump, or absolute home directory is intentionally recorded. Fingerprints identify code and inputs, not deterministic performance or independently audited correctness. Source changes require rebuilding; use the `npm run benchmark` wrapper.

## Current findings and next steps

Read the generated `artifacts/reliability-benchmark/report.md` and `results.json` for the exact observed run. Keep both when sharing results, including false acceptance/rejection and unavailable metrics. Scope is a small synthetic core-engine suite, not comprehensive safety evaluation, real model behavior, RAG, persistent memory, distributed execution, autonomous tools, or a vendor comparison.

The validated Windows/Node 26.12.1 run on 2026-12-22 retained all 96 trials: **9 correct acceptances, 60 correct rejections, 24 false acceptances, 3 false rejections, zero harness errors**, and **24 trials with failed operational constraints** (overlapping some acceptance errors). Across 32 scenarios, 21 met all references, two were partially handled (late effects and synchronous return-time overrun), and nine did not meet the reference decision. The benchmark exited 1. Its reference fingerprint remained `e4b23c609d8cffbd27ea011c5b29620a91abc05c7412010c2909a0dfa5b86345` across the initial and final full runs; the expected outcomes were not altered after observing failures.

Final software validation passed: **153 root tests, 13 server tests, 19 interface/client tests**, strict root/app/server/Vite-config type checks, the root and production interface builds, and all three offline demonstrations. Browser testing in the reviewed Phase 3A implementation covered actual server stop/restart, disabled disconnected controls, manual recovery with fresh empty server state and no workflow replay, reload, success/evidence/handoffs, verification failure with skipped work, and cancellation. Benchmark additions did not change core or interface source, root lockfile, license, provider permissions, or the Git remote. No live provider request, push or publication occurred. Phase 3A is checkpointed as `a15291f`; Phase 3B was subsequently checkpointed as `5013bc7` with its immutable original baseline.

Late-response fixtures explicitly release their deferred response after the engine settles and inspect history after the next event-loop turn. This observes the specified deterministic late completion; it is not an unlimited-duration proof about arbitrary future work. Task deadline fixtures do not exhaust all run/task deadline precedence combinations; those also have existing regression-test coverage. Resource measurements are worker-scoped and exclude the parent runner, compiler, browser and Command Center process.

Useful follow-ups are explicit application-level handoff schemas, cross-task consistency checks, domain-appropriate verifiers, verifiable artifact checks, and a separately designed idempotency policy. Stronger isolation is needed for hard synchronous deadlines or containment of non-cooperative effects. These are recommendations, not new features silently added to Phase 3B.

## Immutable Phase 3B baseline

The original final 96-trial run is preserved byte-for-byte under benchmark/baselines/phase-3b, with results.json, report.md and a fingerprint manifest. Git attributes preserve those bytes across Windows checkouts. Integrity tests pin artifact hashes and the original fixture, reference and scorer source. New benchmark executions continue to write only to the ignored artifacts directory. The archived baseline must never be replaced by an updated run. Checkpoint review passed 155 root tests (including two baseline guards), 13 server tests, 19 interface/client tests, strict checks, builds and all three offline demos. The baseline benchmark exit remains 1; its known findings are preserved.
