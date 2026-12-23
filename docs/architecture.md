# THALA architecture — CLI and HTTP model integration

## Component boundaries

Optional durable execution is a required synchronous sink, configured separately from task plans through `ExecutionPersistence`. The engine writes effective plans, candidate/verification evidence and terminal outcomes through `ExecutionHistory`; `LocalExecutionHistory` implements bounded append-only local files and exclusive non-repeatable-operation reservations using Node built-ins. Host-owned logical IDs span runs; engine-generated run/task/attempt IDs identify individual executions. The Agent Room launcher now enables a host-fixed local store; the engine remains independently usable without storage. Recovery never replays an ambiguous action. See [storage protocol and trust boundaries](execution-history.md).

```text
CLI / application / tests
          |
          v
SequentialOrchestrator ----------------> ExecutionLogger
          |                  |
          v                  v
     AgentRegistry     VerificationEngine
          |                  |
          v                  v
     Agent.execute      Registered Verifier(s)
          |             evaluate criterion + output
          v                  |
 ModelAdapter.generate       v
          |             Validated evidence report
          +------------------+
                    |
                    v
              ExecutionResult
```

The engine imports no UI or provider SDK. Model adapters return text. Agents perform execution only. The application registers trusted verifiers separately and chooses explicit criteria per task. No model-selected verifier or agent-provided verification result is consumed.

CLI integration adds `AdapterAgent -> ModelAdapter -> CliModelAdapter -> SubprocessExecutor`. `CodexCliAdapter` supplies only the optional provider protocol and capability probes; the orchestrator imports no provider implementation. `ModelResponse` may include a bounded `ProcessExecution` report, and agents may return either their existing string output or `{ text, execution }`. That metadata is diagnostic and never authorizes task completion. `AgentExecutionError` carries restricted diagnostic results while keeping error messages free of child output and environment data.

HTTP integration follows `AdapterAgent -> HttpModelAdapter -> HttpTransport`. `OpenAIAdapter` provides only the Responses API encoding/normalization policy; `FetchHttpTransport` provides one native HTTP request with no redirect following or retries. The generic adapter owns consent, environment credential access, byte limits, monotonic deadlines, cancellation, and sanitized errors. Provider modules are not imported by the orchestrator. No provider SDK or runtime dependency is introduced.

`ExecutionMetadata` is a discriminated union of subprocess and HTTP reports. Inspect `execution.kind` before reading process-specific fields such as `exitCode` or `stderr`; existing CLI tests now narrow that union without changing their execution expectations. Available counts are normalized into optional `TokenUsage` fields on model responses, agent responses, and task results. Usage is diagnostic and never evidence of task correctness. Missing counts remain missing, and provider totals are not reconstructed or converted into cost estimates. String-returning agents remain supported.

`VerificationEngine` uses a small internal verifier map rather than a plugin framework or separate verifier registry abstraction. Built-in equality and substring verifiers implement the same public `Verifier` contract as custom checks. They are callable directly, or through `VerificationEngine.verify(criteria, output, options)`, without orchestration or models. An internal `ExecutionControl` provides the shared lifecycle guard for run, task, and verification scopes; it is not part of the public barrel exports.

## Contracts

`AgentConfig`, `ModelRequest`, and `ModelAdapter` retain their Phase 0 roles. Requests may include an AbortSignal. `Agent` exposes configuration and execution, with no verification method. Execution receives a signal context as a third argument. Registration captures configuration and a bound execution method, ignoring additional agent methods.

`TaskSpec` adds a required nonempty array of `AcceptanceCriterion` objects. Each has `id`, `description`, `verifierId`, and `expected` text. All fields must be nonblank; criterion IDs are unique per task. Criteria use AND semantics. There is no inferred natural-language acceptance policy, schema dependency, criteria expression language, or implicit nonempty-output fallback.

`VerifierResult` contains a strict boolean decision, a nonblank reason, and one or more structured evidence observations. Each observation has a description plus expected and actual strings. The engine assigns criterion/verifier identity from the prevalidated plan, validates runtime response fields, copies evidence, and freezes reports. Returned verifier metadata cannot replace the selected criterion or verifier identity.

`Verification` aggregates `CriterionResult` entries. Each contains a status, reason, and evidence. Errored checks have an `invalid_result` or `verifier_error` code and empty evidence; evidence is never fabricated. The aggregate passes only when all entries pass. Malformed reports are discarded rather than retaining unvalidated data. Interrupted reports use `cancelled` or `timed_out`; the interrupted check has that status and later checks are skipped. Completed evidence remains available.

## Execution protocol

1. Validate the complete task array, assigned agents, handoff references, criteria, and verifier availability before any logging, agent, or verifier call. Reject sparse arrays instead of skipping holes. Snapshot task data and deeply freeze the known criterion fields.
2. Start a run scope, then a linked task scope. Emit lifecycle events. Await agent execution with its signal, supplying only its explicitly requested prior verified handoff.
3. Classify thrown execution errors and non-string output as execution failures. Do not invoke verifiers for these cases.
4. For valid text, run every criterion's selected verifier sequentially under the same task/run deadline and cancellation signal. A rejected check, thrown error, or invalid/evidence-free report fails verification. Continue remaining criteria for diagnostic completeness unless cancellation or expiry stops them.
5. Only a fully passed report and a final live-scope check permit task success and insertion into the handoff output map. A verification failure retains candidate output and report. Failure, cancellation, and expiry skip all remaining tasks. Late responses cannot mutate results, publish evidence, or produce handoffs.
6. Return ordered results and overall status. There are no automatic retries or autonomous delegations.

Criteria are snapshotted before awaiting execution and standalone verification, so modifications to caller-owned criteria cannot change a running plan. Reports retain detached, frozen evidence. This guards ordinary mutations; it is not hostile-code isolation or tamper-proof storage.

## Error and logging semantics

Configuration errors reject the run before side effects. Task errors return failed results with `failureKind: 'execution'` or `'verification'`. Verification failures preserve output and a complete report; their summary error lists unsuccessful criterion IDs and reasons.

Existing lifecycle event names remain. A verification failure adds `task.verification_failed` followed by `task.failed`, both classified as verification failures. Execution failures emit `task.failed` with execution classification. `task.verified` and `task.succeeded` are emitted only after all criteria pass. Events retain run correlation IDs, UTC timestamps, and final run status.

Cancellation and expiry add `task.cancelled` and `task.timed_out`, including execution/verification stage and run/task scope. Terminal run statuses are `succeeded`, `failed`, `cancelled`, or `timed_out`. The first terminal task outcome governs skipped tasks; later cancellation does not rewrite a recorded failure. See [reliability semantics](reliability.md) for exact deadline and race behavior.

Phase 2A additionally recognizes trusted subprocess adapter interruption reports with `scope: 'subprocess'`; an engine-owned run/task interruption takes priority. A process exit, a provider's completed-turn event, and even a well-formed candidate are insufficient for success until the independent verifier passes. Default logs never serialize process reports or child output.

HTTP interruption reports use `scope: 'http'` with the same precedence. Authentication failures, rate limits, network failures, malformed/unexpected output, refusals, and incomplete generation are execution failures rather than verification failures. A successful HTTP exchange carrying an incorrect candidate is a verification failure. The output-map acceptance gate and fail-fast sequential behavior remain unchanged.

Default logs omit prompt content, output, evidence, and exception messages. Returned results provide the diagnostic record; configured ExecutionHistory additionally retains sanitized execution and verification evidence through the optional local durable store. Caller-supplied IDs can themselves reveal information. A synchronous logger failure rejects the run immediately, possibly after agent side effects, so caller retries can repeat work.

## Trust and scope

The orchestrator controls completion, the application controls criteria and verifier implementations, and the agent supplies candidate text. Evidence structure is checked; a custom verifier's truthfulness or actual determinism cannot be enforced by this contract. Built-ins provide reproducible text comparisons only. A satisfied substring criterion does not establish the correctness of the full output.

Core orchestration runs in one process with shared registered instances; CLI workers run as child processes, and live HTTP requests are separately gated. Cancellation bounds waiting and requests child/network cancellation, not arbitrary synchronous code or external side effects. There is no OS isolation, persistent agent memory, autonomous tool runner, RAG, or distributed execution. The optional local evidence/history store described above is distinct from agent memory. The optional local UI is a separate application described below. Byte caps bound retained HTTP content, not total process memory or remote computation. See [CLI integration](cli-integration.md) for unchanged process-tree limitations and [HTTP adapters](api-adapters.md) for API credentials, cancellation, and provider compatibility limits.

## Validation

Node.js tests retain Phase 0 and Phase 1A coverage for assignment, sequencing, handoffs, evidence gating, malformed reports, and independent verification. Reliability tests use deferred promises, a virtual monotonic clock, and native timers to cover hanging/non-cooperative work, cancellation, deadline races, late resolutions/rejections, partial evidence, and timer/listener cleanup. Strict TypeScript checking covers the public API. Tests and the demo run without model API calls.

## Optional local Agent Room

The separate `command-center/` package provides the loopback HTTP boundary and React/Vite Agent Room. Host-owned connection factories construct provider-neutral adapters from validated custom definitions. User workflows compile into explicit sequential task plans and mandatory verification policies. A pre-task hook supports declared human boundaries under cancellation/deadlines; it cannot override verification or permission policy. The supplied host enables only offline connections. Ordered room entries and results use the existing local history implementation; reconnect replaces a snapshot without replaying actions. See [Agent Room](agent-room.md) for configuration, security, recovery and limitations.

## Offline reliability benchmark (Phase 3B)

The separate `benchmark/` sources consume the existing engine through deterministic fixture agents and independent verifiers. A frozen reference manifest and an engine-independent scorer distinguish acceptance errors from operational violations. Each measured trial uses a fresh local Node subprocess with a restricted inherited environment, structured fixture arguments, and a parent watchdog. Results retain raw events/evidence and explicit metric availability. No provider, interface, storage, or new runtime dependency is required. Known limitations deliberately produce benchmark findings rather than changing the engine or oracle to obtain a green report. See [benchmark methodology and sources](reliability-benchmark.md).
