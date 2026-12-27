# Phase 1B: execution reliability

Phase 1A is preserved in local commit `0306c83`, created after the owner approved MIT and the notice `Copyright (c) 2026 Lynda Speece`. Phase 1B changes remain local; no GitHub push is authorized.

## Configuration and propagation

`SequentialOrchestrator.run(tasks, options)` accepts:

| Setting | Meaning |
| --- | --- |
| `options.signal` | Caller-owned AbortSignal cancelling the run |
| `options.timeoutMs` | Total run budget after plan validation |
| `options.taskTimeoutMs` | Default budget for each task |
| `task.timeoutMs` | Per-task override of the default budget |

Budgets are optional integer milliseconds in the native timer range, 0 through 2,147,483,647. Zero expires immediately; an omitted value has no deadline. Invalid options reject before logging, timers, or execution. A task budget starts before its `task.started` event and includes execution, all verification criteria, and acceptance. It resets for the next task, but the run budget never resets. Preflight validation is synchronous and outside the run budget.

Agents receive `execute(task, handoff, { signal })`. Verifiers receive `{ criterion, output, signal }`. Mock agents forward the signal in `ModelRequest`; built-in checks observe it before comparing text. The signals are request-scoped; implementations should pass them through to abortable I/O and remove their own listeners/release their own resources. Existing implementations may ignore the new argument and remain source-compatible.

`VerificationEngine.verify(criteria, output, { signal, timeoutMs })` offers the same guarantees without an agent or orchestrator. Its optional timeout covers all criteria together. Orchestrated verification inherits the exact task/run deadline; it does not start a fresh task budget.

## Completion and outcomes

| Condition | Task result | Run result |
| --- | --- | --- |
| Execution and all checks accepted before interruption | `status: 'succeeded'` | `succeeded` if all tasks succeed |
| Agent throws or returns a non-string | `status: 'failed', failureKind: 'execution'` | `failed` |
| Check rejects, throws, or returns malformed/missing evidence | `status: 'failed', failureKind: 'verification'` | `failed` |
| Caller aborts | `status: 'cancelled'` | `cancelled` |
| Active run/task deadline expires | `status: 'timed_out'` | `timed_out` |

Cancelled and timed-out task results include a generic reason, deadline/cancellation scope, and `stage: 'execution'` or `'verification'`. If execution already finished, candidate output is retained. If verification was interrupted, its frozen partial report retains completed criterion evidence, marks the interrupted criterion, and skips remaining criteria. Missing or late evidence is never fabricated or accepted.

The first unsuccessful task stops the sequential plan; later tasks are skipped. A pre-aborted run or zero budget records the first scheduled task as interrupted without calling its agent. Previously committed successful task results remain successful. If a caller cancels after a task's success event, later tasks are prevented from executing; a final run check can report cancellation/expiry even when its tasks already committed successfully. Already recorded task failures are not replaced by later stop requests. The run status is finalized before its final lifecycle event.

## Deadline and race rules

`ExecutionControl` uses `performance.now()` to compute absolute monotonic deadlines. A private WeakMap associates harness-owned signals with their scope, allowing descendants to inherit precise deadlines and trusted interruption metadata. No global option state or public scheduler abstraction is introduced.

The earliest applicable deadline wins; equal run/task deadlines attribute timeout to the run. Scopes check both timer callbacks and every asynchronous return, before validating evidence and committing success. Delayed timer delivery therefore cannot authorize an overdue response. The final acceptance check and output-map commit contain no awaits or application callbacks.

Cancellation observed before the applicable deadline remains terminal, even if later work delays creation of a child scope. If the deadline already elapsed before cancellation is observed, timeout wins. Once a scope records interruption, later signals cannot change it. Caller-provided abort reasons are opaque and are neither logged nor used to manufacture timeout classifications: even `AbortSignal.timeout(...)` supplied by the caller is classified as caller cancellation. Configure harness budgets for `timed_out` outcomes. Agents/verifiers throwing timeout-shaped or AbortError-shaped objects do not override harness state.

The promise guard installs its abort listener before invoking application code. When interrupted it stops waiting, retains rejection handlers on the abandoned operation, and ignores late resolutions and rejections. These callbacks cannot append results, evidence, logs, or handoffs. A subsequent run has independent local result state.

## Logging and cleanup

Existing successful execution/verification and ordinary failure events are preserved. Interrupted tasks emit `task.cancelled` or `task.timed_out` with stage and scope, followed by skipped-task events and `run.finished` with terminal status. No `task.verified` or `task.succeeded` event is emitted for an interrupted task. Earlier completed criterion evidence remains in returned reports rather than content-free default logs.

Every scope clears its deadline timer and removes upstream listeners in `finally`, including on normal success, task failure, interruption, and logger exceptions. Promise guards remove their own abort listeners on settlement. Early native timer callbacks re-arm only for the remaining absolute budget. Timers stay referenced while active so the process can deliver configured timeouts. Cleanup applies to harness-owned resources; custom agents and verifiers retain responsibility for theirs. Logging remains synchronous; sink exceptions reject the run rather than becoming agent failures.

## Limitations

Cancellation is cooperative. The harness cannot forcibly terminate arbitrary synchronous code, preempt a blocked event loop, reverse external side effects, or reclaim arbitrary agent-owned sockets/timers/processes. A synchronous infinite loop still blocks the process indefinitely. If finite synchronous work returns after expiry, its response is rejected; interruption delivery was still delayed while it ran.

Non-cooperative asynchronous work can continue after the run result is returned, consume memory/resources, keep the process alive, or perform side effects. Sequential orchestration describes accepted task scheduling; it does not isolate abandoned operations from later or concurrent runs. Applications must use reentrant implementations and explicit resource ownership. There is no periodic event-loop yield or real-time scheduling guarantee.

Without caller cancellation or a configured budget, a hanging operation still hangs. Verification remains only as strong as trusted criteria/verifier code. There are no automatic retries, durable storage, real model providers, RAG, persistent memory, graphical interfaces, process isolation, or distributed workers. No runtime dependency was added.

## Validation

The suite retains all 39 Phase 1A tests and adds adversarial reliability coverage for native and virtual deadlines, hanging agents/verifiers, same-turn races, cumulative budgets, non-cooperative late responses, caller cancellation, partial evidence, and cleanup. Native timer resource counts and abort-listener counts are checked on terminal paths. The demonstration runs both mock tasks with explicit run/task budgets and exits unsuccessfully for any non-success run status.

Validation in the reconciled repository passed on Node.js v26.12.1:

| Command/review | Result |
| --- | --- |
| `npm run typecheck` | Passed with strict TypeScript settings |
| `npm test` | 70 passed, zero failed/cancelled/skipped |
| `npm run demo` | Passed; two successful mock tasks and three passed criteria |
| Full Phase 1B diff | Ten intended files; whitespace check passed; no known credential or machine-path patterns found |
| Dependency/license review | Package manifest, lockfile, ignore rules, and approved LICENSE unchanged since the checkpoint |

All work was confined to the reconciled repository. Phase 1A remains checkpointed at `0306c83`. Before Phase 2A, the owner requested a Phase 1B review and local checkpoint. Strict type checking, all 70 tests, and the demonstration were rerun successfully, and the complete ten-file diff was reviewed before staging and committing. Existing GitHub history and origin are preserved; no push was performed.
