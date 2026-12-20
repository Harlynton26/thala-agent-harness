# THALA architecture — Phase 1A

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

`VerificationEngine` is the only new component. It uses a small internal verifier map rather than a plugin framework or separate verifier registry abstraction. Built-in equality and substring verifiers implement the same public `Verifier` contract as custom checks. They are callable directly, or through `VerificationEngine.verify(criteria, output)`, without orchestration or models.

## Contracts

`AgentConfig`, `ModelRequest`, and `ModelAdapter` retain their Phase 0 roles. `Agent` now exposes configuration and execution, with no verification method. Registration captures configuration and a bound execution method, ignoring additional agent methods.

`TaskSpec` adds a required nonempty array of `AcceptanceCriterion` objects. Each has `id`, `description`, `verifierId`, and `expected` text. All fields must be nonblank; criterion IDs are unique per task. Criteria use AND semantics. There is no inferred natural-language acceptance policy, schema dependency, criteria expression language, or implicit nonempty-output fallback.

`VerifierResult` contains a strict boolean decision, a nonblank reason, and one or more structured evidence observations. Each observation has a description plus expected and actual strings. The engine assigns criterion/verifier identity from the prevalidated plan, validates runtime response fields, copies evidence, and freezes reports. Returned verifier metadata cannot replace the selected criterion or verifier identity.

`Verification` aggregates `CriterionResult` entries. Each contains a `passed`, `failed`, or `error` status, reason, and evidence. Errored checks have an `invalid_result` or `verifier_error` code and empty evidence; evidence is never fabricated for a verifier that did not provide valid observations. The aggregate passes only when all entries pass. Malformed reports are discarded rather than retaining unvalidated data.

## Execution protocol

1. Validate the complete task array, assigned agents, handoff references, criteria, and verifier availability before any logging, agent, or verifier call. Reject sparse arrays instead of skipping holes. Snapshot task data and deeply freeze the known criterion fields.
2. Emit lifecycle events. Await agent execution, supplying only its explicitly requested prior verified handoff.
3. Classify thrown execution errors and non-string output as execution failures. Do not invoke verifiers for these cases.
4. For valid text, run every criterion's selected verifier sequentially. A rejected check, thrown error, or invalid/evidence-free report fails verification. Continue remaining criteria for diagnostic completeness.
5. Only a fully passed report permits task success and insertion into the handoff output map. A verification failure retains candidate output and report in a failed task result. Both failure kinds skip all remaining tasks.
6. Return ordered results and overall status. There are no automatic retries or autonomous delegations.

Criteria are snapshotted before awaiting execution and standalone verification, so modifications to caller-owned criteria cannot change a running plan. Reports retain detached, frozen evidence. This guards ordinary mutations; it is not hostile-code isolation or tamper-proof storage.

## Error and logging semantics

Configuration errors reject the run before side effects. Task errors return failed results with `failureKind: 'execution'` or `'verification'`. Verification failures preserve output and a complete report; their summary error lists unsuccessful criterion IDs and reasons.

Existing lifecycle event names remain. A verification failure adds `task.verification_failed` followed by `task.failed`, both classified as verification failures. Execution failures emit `task.failed` with execution classification. `task.verified` and `task.succeeded` are emitted only after all criteria pass. Events retain run correlation IDs, UTC timestamps, and final run status.

Default logs omit prompt content, output, evidence, and exception messages. Returned results provide the diagnostic record; durable evidence storage is not included. Caller-supplied IDs can themselves reveal information. A synchronous logger failure rejects the run immediately, possibly after agent side effects, so caller retries can repeat work.

## Trust and scope

The orchestrator controls completion, the application controls criteria and verifier implementations, and the agent supplies candidate text. Evidence structure is checked; a custom verifier's truthfulness or actual determinism cannot be enforced by this contract. Built-ins provide reproducible text comparisons only. A satisfied substring criterion does not establish the correctness of the full output.

Everything runs in one process with shared registered instances. No isolation, timeout, cancellation, persistent memory, evidence store, external provider, autonomous tool runner, RAG, distributed execution, or UI is introduced. Evidence includes complete output for each built-in check and can increase memory use. Arbitrarily large or hanging workloads remain a limitation.

## Validation

Node.js tests retain Phase 0 coverage for assignment, sequencing, handoffs, results, registry validation, logging failures, and run separation. New tests cover wrong nonempty answers, malformed outputs, missing/malformed evidence, verifier exceptions, rejected checks, multiple criteria, independent execution, self-report bypass attempts, and mutation-resistant snapshots. Strict TypeScript checking covers the public API. Tests and the demo run without model API calls.
