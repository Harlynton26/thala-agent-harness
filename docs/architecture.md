# THALA architecture — Phase 2A

## Component boundaries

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

Default logs omit prompt content, output, evidence, and exception messages. Returned results provide the diagnostic record; durable evidence storage is not included. Caller-supplied IDs can themselves reveal information. A synchronous logger failure rejects the run immediately, possibly after agent side effects, so caller retries can repeat work.

## Trust and scope

The orchestrator controls completion, the application controls criteria and verifier implementations, and the agent supplies candidate text. Evidence structure is checked; a custom verifier's truthfulness or actual determinism cannot be enforced by this contract. Built-ins provide reproducible text comparisons only. A satisfied substring criterion does not establish the correctness of the full output.

Core orchestration runs in one process with shared registered instances; explicitly configured CLI workers run as child processes. Cancellation and deadlines bound waiting and request child termination, not arbitrary synchronous code or external side effects. No OS isolation, persistent memory, evidence store, direct model API, autonomous tool runner, RAG, distributed execution, or UI is introduced. The optional provider-specific CLI adapter requires owner authorization. Evidence can increase memory use. The transport has its own default deadline, but ordinary agents without configured deadlines remain unbounded. See [CLI integration](cli-integration.md) for environment, filesystem, provider-permission, and process-tree limitations.

## Validation

Node.js tests retain Phase 0 and Phase 1A coverage for assignment, sequencing, handoffs, evidence gating, malformed reports, and independent verification. Reliability tests use deferred promises, a virtual monotonic clock, and native timers to cover hanging/non-cooperative work, cancellation, deadline races, late resolutions/rejections, partial evidence, and timer/listener cleanup. Strict TypeScript checking covers the public API. Tests and the demo run without model API calls.
