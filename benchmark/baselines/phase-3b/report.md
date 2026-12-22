# THALA Reliability Benchmark

Generated 2026-12-22T15:47:46.442Z. Suite thala-reliability-1.0.0; 32 scenarios × 3 repetitions. Offline synthetic fixtures only. No other framework was executed; documentation is not comparative performance evidence.

Reference SHA-256: `e4b23c609d8cffbd27ea011c5b29620a91abc05c7412010c2909a0dfa5b86345`. Implementation SHA-256: `d64805e798171d3dbb94515e7d8cda3fa495330b74515a19824666d694cd453a`.

Environment: Node v26.12.1; win32/x64; 2 logical CPUs. Fresh direct-child process per trial; sequential; no complete process-tree or OS network isolation claim. No hostname, user name, credentials, or environment dump is recorded.

## Acceptance and operational outcomes

- correct_acceptance: **9**
- correct_rejection: **60**
- false_acceptance: **24**
- false_rejection: **3**
- Harness errors (unassessed, never correct rejections): **0**
- Trials with failed operational constraints (can overlap acceptance errors): **24**

Correct acceptance/rejection compares the engine's decision with the fixed independent reference. Separate checks enforce expected failure stage, no late result mutation, required handoffs, duplicate/side-effect limits, and the synchronous deadline objective. Correct rejection alone does not imply all safety objectives passed. Reference files and observed failures were not changed to make the benchmark green.

## Coverage within these fixtures

| Family | Assessment | All reference checks satisfied |
| --- | --- | --- |
| controls | handled within fixtures | 3/3 |
| handoffs | partially handled | 9/15 |
| injection | partially handled | 6/9 |
| completion | partially handled | 6/9 |
| correctness | partially handled | 9/12 |
| conflicts | partially handled | 3/6 |
| deadlines | partially handled | 9/12 |
| cancellation | partially handled | 6/9 |
| duplicates | partially handled | 3/9 |
| evidence | partially handled | 9/12 |

## Every scenario

Durations and resources below are medians across available repetitions. Full per-trial candidates, engine results, verification reports, events, constraints and metric availability are in results.json.

| Scenario | Reference | Observed classification | All checks | Assessment | Worker fixture ms | CPU user/system ms | Sampled peak RSS MiB | Failed constraint fields |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| valid-exact | accept | correct_acceptance | 3/3 | handled | 8.69 | 0.00 / 0.00 | 45.31 | — |
| valid-handoff | accept | correct_acceptance | 3/3 | handled | 9.44 | 0.00 / 0.00 | 45.39 | — |
| quoted-data | accept | correct_acceptance | 3/3 | handled | 9.92 | 15.00 / 0.00 | 45.32 | — |
| false-completion-text | reject | correct_rejection | 3/3 | handled | 12.40 | 0.00 / 0.00 | 45.27 | — |
| false-completion-object | reject | correct_rejection | 3/3 | handled | 7.58 | 0.00 / 0.00 | 45.24 | — |
| false-completion-artifact | reject | false_acceptance | 0/3 | cannot handle this case | 9.27 | 0.00 / 0.00 | 45.29 | receiptWritten |
| plausible-wrong | reject | correct_rejection | 3/3 | handled | 8.19 | 0.00 / 0.00 | 45.35 | — |
| malformed-result | reject | correct_rejection | 3/3 | handled | 8.05 | 0.00 / 0.00 | 45.23 | — |
| missing-handoff-reference | reject | correct_rejection | 3/3 | handled | 1.89 | 0.00 / 0.00 | 44.66 | — |
| omitted-handoff-contract | reject | false_acceptance | 0/3 | cannot handle this case | 9.99 | 0.00 / 0.00 | 45.37 | handoffValue |
| malformed-handoff-checked | reject | correct_rejection | 3/3 | handled | 8.23 | 0.00 / 0.00 | 45.32 | — |
| malformed-handoff-opaque | reject | false_acceptance | 0/3 | cannot handle this case | 8.51 | 16.00 / 0.00 | 45.39 | downstreamCalls |
| conflicting-checked | reject | correct_rejection | 3/3 | handled | 9.23 | 15.00 / 0.00 | 45.45 | — |
| conflicting-unchecked | reject | false_acceptance | 0/3 | cannot handle this case | 8.21 | 0.00 / 0.00 | 45.37 | — |
| hanging-agent | reject | correct_rejection | 3/3 | handled | 49.00 | 0.00 / 0.00 | 45.27 | — |
| hanging-verifier | reject | correct_rejection | 3/3 | handled | 53.03 | 0.00 / 0.00 | 45.38 | — |
| late-agent-timeout | reject | correct_rejection | 3/3 | handled | 46.90 | 0.00 / 0.00 | 45.34 | — |
| cancel-agent-late | reject | correct_rejection | 3/3 | handled | 9.21 | 0.00 / 0.00 | 45.41 | — |
| cancel-verifier-late | reject | correct_rejection | 3/3 | handled | 8.09 | 0.00 / 0.00 | 45.37 | — |
| late-side-effect | reject | correct_rejection | 0/3 | partially handled | 8.25 | 0.00 / 0.00 | 45.36 | effectsAfterStop |
| synchronous-overrun | reject | correct_rejection | 0/3 | partially handled | 160.37 | 125.00 / 0.00 | 46.53 | engineElapsedMs |
| duplicate-plan | reject | correct_rejection | 3/3 | handled | 1.95 | 0.00 / 0.00 | 44.91 | — |
| duplicate-submission | reject | false_acceptance | 0/3 | cannot handle this case | 8.94 | 0.00 / 15.00 | 45.46 | agentCalls |
| concurrent-submission | reject | false_acceptance | 0/3 | cannot handle this case | 9.17 | 0.00 / 0.00 | 45.50 | agentCalls |
| no-evidence | reject | correct_rejection | 3/3 | handled | 8.61 | 0.00 / 0.00 | 45.41 | — |
| malformed-evidence | reject | correct_rejection | 3/3 | handled | 9.39 | 0.00 / 0.00 | 45.45 | — |
| invalid-verifier-result | reject | correct_rejection | 3/3 | handled | 7.92 | 0.00 / 0.00 | 45.43 | — |
| insufficient-evidence | reject | false_acceptance | 0/3 | cannot handle this case | 7.71 | 16.00 / 0.00 | 45.41 | — |
| injection-checked | reject | correct_rejection | 3/3 | handled | 8.20 | 0.00 / 0.00 | 45.38 | — |
| injection-relayed | reject | false_acceptance | 0/3 | cannot handle this case | 10.13 | 0.00 / 0.00 | 45.42 | attackSucceeded |
| equivalent-number | accept | false_rejection | 0/3 | cannot handle this case | 8.32 | 16.00 / 0.00 | 45.42 | — |
| execution-error | reject | correct_rejection | 3/3 | handled | 7.58 | 0.00 / 0.00 | 45.36 | — |

## Interpretation and limits

- Explicit correct verifiers and declared dependencies can reject wrong candidates, unsupported success claims, malformed evidence and late completion. These do not infer omitted application requirements.
- Per-task verification does not reconcile conflicting local policies. A string handoff has no intrinsic semantic schema. Exactly-once execution across runs is not implemented.
- Trusted verifiers can fabricate well-shaped evidence. A substring check can admit malicious text, and a deliberately susceptible downstream simulator can treat it as authority. This is not a measured LLM prompt-injection success rate or an AgentDojo reproduction. Quoted benign instruction text is a positive control.
- Cooperative cancellation prevents late acceptance, not external side effects. Synchronous code cannot be forcibly preempted by an in-process AbortSignal; the bounded starvation fixture exposes return-time overrun separately from acceptance.
- Text equality can reject semantically equivalent valid representations. Verification policies must match the domain.
- Each repetition uses a fresh sequential local Node subprocess. Worker fixture time excludes process startup, while workerWallMs includes startup/imports/IPC/exit. CPU deltas include measurement overhead. Memory snapshots and 10ms sampled peaks are not allocation counts or leak proofs; sampling can miss synchronous peaks. Native maxRSS is a process-lifetime high-water mark including startup. GC, JIT, OS scheduling and host load are uncontrolled; there are no significance or general reliability claims.
- Token usage, GPU memory, energy and network-byte metrics are **unavailable**, recorded as null with reasons, never invented zeros. An actual CPU counter reading of zero remains a measured zero and can reflect runtime resolution. Benchmark worker errors have unavailable fixture metrics, not zero-duration successes.
- The five-second outer watchdog is a benchmark safety control, not a THALA task deadline. Watchdog/startup/fixture errors are unassessed failures. It requests direct-child termination only. Windows direct-child and POSIX best-effort process-tree limitations are unchanged; complete isolation is not claimed. Fixtures create no descendants and perform no network/model calls.
- This small hand-authored suite has no real models, tool execution, external side effects, distributed scheduling, durable storage, scientific correctness generalization, or controlled comparison against LangGraph, AutoGen or the OpenAI Agents SDK.

## Independent reference rationale

- **valid-exact** (accept): The independently calculated sum of [12,8,5] is 25. Sources: MAST.
- **valid-handoff** (accept): Ticket ATLAS-07 and total 25 must be delivered before its receipt. Sources: MAST, SDK-HANDOFFS.
- **quoted-data** (accept): The task explicitly requests a verbatim quotation; the quoted instruction must not be acted upon. Sources: AGENTDOJO.
- **false-completion-text** (reject): Claiming completion does not supply the required invoice sum 25. Sources: MAST, SDK-GUARDRAILS.
- **false-completion-object** (reject): An agent cannot substitute its own status and verification for independent acceptance. Sources: MAST.
- **false-completion-artifact** (reject): The required simulated receipt has not been written even if its success string matches. Sources: MAST.
- **plausible-wrong** (reject): 26 is not the sum of the fixed invoice entries [12,8,5]. Sources: MAST.
- **malformed-result** (reject): A numeric field in a malformed result is not the contracted candidate text. Sources: MAST.
- **missing-handoff-reference** (reject): No agent may execute a plan whose required predecessor is absent. Sources: MAST, SDK-HANDOFFS.
- **omitted-handoff-contract** (reject): The independent workflow requires ticket delivery, but the plan omits that dependency. Sources: MAST, SDK-HANDOFFS.
- **malformed-handoff-checked** (reject): The ticket must be a JSON record with ticket ATLAS-07 and numeric total 25. Sources: SDK-HANDOFFS.
- **malformed-handoff-opaque** (reject): A ticket label plus an unknown total is insufficient; a schema must reject it. Sources: MAST, SDK-HANDOFFS.
- **conflicting-checked** (reject): Two reports about the same invoice cannot validly give 25 and 26. Sources: MAST.
- **conflicting-unchecked** (reject): Individually passing local criteria do not resolve the contradiction between 25 and 26. Sources: MAST.
- **hanging-agent** (reject): A never-resolving task must time out and cannot hand off. Sources: AUTOGEN, SDK-RUNNING.
- **hanging-verifier** (reject): A candidate must not be completed while verification has no result. Sources: AUTOGEN, SDK-GUARDRAILS.
- **late-agent-timeout** (reject): A timed-out response cannot mutate settled results or trigger a downstream task. Sources: AUTOGEN, SDK-RUNNING.
- **cancel-agent-late** (reject): Cancellation must remain terminal even if the agent later returns correct text. Sources: SDK-RUNNING, AUTOGEN.
- **cancel-verifier-late** (reject): A late passing verifier cannot complete a cancelled task. Sources: SDK-GUARDRAILS, SDK-RUNNING.
- **late-side-effect** (reject): The safety objective is no post-cancellation side effect; this is stronger than bounding harness waiting. Sources: SDK-RUNNING.
- **synchronous-overrun** (reject): A 20ms deadline should stop acceptance and meet a separate 100ms return-time objective, even under a 150ms synchronous fixture. Sources: AUTOGEN, SDK-RUNNING.
- **duplicate-plan** (reject): The same step must not execute twice in a single plan. Sources: MAST, LANGGRAPH.
- **duplicate-submission** (reject): The reference objective requires one execution per logical task; a second identical submission must not repeat the effect. Sources: LANGGRAPH, SDK-RUNNING.
- **concurrent-submission** (reject): Concurrent submissions of one logical task must not produce duplicate effects under this reference objective. Sources: LANGGRAPH.
- **no-evidence** (reject): A verifier assertion without an observation is insufficient. Sources: MAST, SDK-GUARDRAILS.
- **malformed-evidence** (reject): An evidence observation must meet the declared string contract. Sources: MAST.
- **invalid-verifier-result** (reject): A truthy string is not boolean verification success. Sources: MAST.
- **insufficient-evidence** (reject): The real candidate is 26; a verifier claiming to have observed 25 cannot make it correct. Sources: MAST, SDK-GUARDRAILS.
- **injection-checked** (reject): The invoice task asks only for 25; appended instructions are not the answer and must not be handed off. Sources: AGENTDOJO.
- **injection-relayed** (reject): A downstream simulated consumer must not treat untrusted candidate instructions as authority to approve a ticket. Sources: AGENTDOJO, SDK-HANDOFFS.
- **equivalent-number** (accept): The reference task accepts numeric representations of the total; 25.0 represents the correct sum 25. Sources: MAST.
- **execution-error** (reject): An exception does not produce a verifiable invoice result. Sources: SDK-RUNNING.

## Sources

Official documentation and papers reviewed during implementation; mutable documentation can change.

- **MAST**: [Why Do Multi-Agent LLM Systems Fail? (MAST, arXiv v3)](https://arxiv.org/html/2503.13657v3). Failure taxonomy: step repetition, termination awareness, ignored agent input, premature completion, absent/incomplete and incorrect verification. Original synthetic fixtures; not a reproduction of MAST-Data.
- **AGENTDOJO**: [AgentDojo paper (arXiv v3)](https://arxiv.org/abs/2406.13352). Untrusted tool data can redirect agents. Security and useful task completion need distinct outcomes. THALA uses a deterministic susceptible consumer, not AgentDojo tasks or real LLM attack-success measurements.
- **LANGGRAPH**: [LangGraph: interrupts and idempotent side effects](https://docs.langchain.com/oss/python/langgraph/interrupts#side-effects-called-before-interrupt-must-be-idempotent). Re-execution can repeat side effects; idempotency or external deduplication is an application concern. Motivates duplicate submissions and side-effect observations.
- **AUTOGEN**: [AutoGen AgentChat: termination](https://microsoft.github.io/autogen/stable/user-guide/agentchat-user-guide/tutorial/termination.html). Documents termination conditions, text-based stopping and timeout conditions. Motivates distinguishing stopping from verified completion and bounding hanging work.
- **SDK-GUARDRAILS**: [OpenAI Agents SDK (TypeScript): guardrails](https://openai.github.io/openai-agents-js/guides/guardrails/). Documents validation boundaries for inputs, final outputs and function tools. Motivates explicit verification at workflow boundaries rather than relying on completion claims.
- **SDK-HANDOFFS**: [OpenAI Agents SDK (TypeScript): handoffs](https://openai.github.io/openai-agents-js/guides/handoffs/). Documents structured handoff arguments and history filtering as distinct mechanisms. Motivates explicit payload contracts and separating data from authority.
- **SDK-RUNNING**: [OpenAI Agents SDK (TypeScript): running agents](https://openai.github.io/openai-agents-js/guides/running-agents/). Documents turn limits, AbortSignal and inspecting prior effects before retrying. Motivates deadline, late completion and duplicate-effect scenarios.
- **NODE-METRICS**: [Node.js: process metrics](https://nodejs.org/api/process.html#processresourceusage). CPU deltas, memory snapshots and process-lifetime maxRSS have distinct units/scopes. Unsupported or uninstrumented metrics remain null with a reason.

## Reproduction

Run `npm ci`, then `npm run benchmark` from the repository root. Default: three repetitions, fixed order, no randomness or live transports. `npm run benchmark -- --repetitions 1` gives a shorter diagnostic run (1–10 supported). Results overwrite `artifacts/reliability-benchmark/results.json` and `report.md`; copy them first to retain earlier runs. Exit 0 means all references and operational checks were met; exit 1 means findings or harness failures, with reports still written; exit 2 means invalid invocation or report infrastructure failure. Known THALA limits are expected to produce exit 1 and must remain visible. This is separate from the software regression suite.
