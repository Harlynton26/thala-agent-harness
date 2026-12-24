# Proposal generation and WaveLab verification boundaries

## Phase A: text-only proposals

Use the existing OpenAI Responses API adapter for the first text-only live proposal run. It sends `tools: []`, `tool_choice: none`, no background processing, no stored conversation, and an explicit output-token bound. The adapter exposes no filesystem, process or tool dispatcher. Tool output types fail closed. Native HTTP transport disables redirect following and retries. A malicious prompt or returned source remains data; the model cannot grant itself host capabilities. Trusted adapter/transport code and provider behavior remain boundaries.

The current Codex CLI adapter is not approved for this scope. It launches a tool-capable CLI. Read-only filesystem mode and JSON event inspection do not enforce no-project-execution/no-tools before execution. Existing host rejection remains unchanged. A prompt saying “do not use tools” does not fix this. No CLI authentication is borrowed for API requests, and no API fallback is automatic.

A development scope may explicitly set `purpose: proposal-only` and `checkId: ""`. This allows configured architecture/proposal/review tasks without installing or running a project check. The usual workspace identity, source versions, independent task/handoff criteria, maximum requests, output bound, cancellation, deadlines, durable reservations and exact live-scope approval still apply. An unknown purpose or a check smuggled into proposal-only scope is rejected. Scope purpose is part of the approval digest and durable history. Applying an exact proposal still requires its own approval. It settles as proposal_applied (functionally unverified), releases the proposal-run lock, and recovers without replay; this is not project completion. Functional review for that scope is prohibited; no project verification or completion receipt is manufactured. Existing checked workflows are unchanged.

In Workflows, select “Proposal generation only (no project execution)” in the host-check selector. Configure each role using a host-registered OpenAI API connection, explicit API-supported model and structural task/handoff criteria. Architecture schema should validate the model/plan contract; proposal schema must restrict the four approved file paths and bounded content; review schema records findings/uncertainty. Structural acceptance and reviewer opinions do not establish functional correctness. Never use an expected scripted architecture or success string as semantic acceptance for novel output.

### Activation and fresh authorization

No new host connection or credential was installed by this change. The current process has no OPENAI_API_KEY (presence check only). CLI model `gpt-6.1-sol` is not presumed to be API-accessible. Owner must select an API-supported model and separately supply an API key to the local host environment; API usage is billed separately from CLI/ChatGPT sign-in. Do not paste credentials into configuration, logs or conversation.

Host-only `.state/development-host.json` can register an `openai-api` connection with an explicit model allowlist and maxOutputTokens, with `checks: []`. Existing live scope checks remain mandatory. Restart the local server after host configuration. Ordinary workflow Start cannot dispatch this connection outside an approved development scope.

Proposed first authorization: exactly three sequential requests (Architect, Developer, Reviewer), no retries, one fresh disposable project, requirements-only approved source context plus the preceding role output, 4096 output tokens/request (including reasoning where applicable), 180-second run/60-second tasks, at most 64 KiB/request and response. No model tools, commands, writes, project execution, Git, installation, browsing or paid-credit purchases. Model and account pricing must be settled before approval. Maximum output is 12288 tokens across three requests, not a monetary ceiling: inputs and model pricing also matter, and cancellation cannot reverse billed work. Live requests remain unauthorized until the owner explicitly approves the exact model, transmitted context and bounded scope shown in THALA.

## Phase B: independent behavioral mechanism

`server/wavelab-verifier.ts` is independently executable host code for a four-asset candidate. It retains the nine WaveLab numerical reference cases, absolute tolerance 1e-10, speed reference, invalid input cases, and explicit controls/build obligations established before agent execution. Host expectations are not passed into the candidate probe request. It does not compare against a predetermined implementation. Source hashes bind the exact candidate and four built outputs, not correctness or semantic equivalence.

Evidence records the criteria digest, candidate digest, boundary identity, numerical expected/actual observations, per-case outcomes, duration, and interruption status. The candidate is read independently before and after testing. Wrong/malformed/nonfinite observations, missing build artifacts, stdout receipts and agent success flags fail. Cancellation/deadlines cover observations and non-cooperative asynchronous callbacks; late-opened sessions are closed best effort. Unconfirmed cleanup rejects a result; cleanup waiting is bounded to 500 ms. An arbitrary synchronous host callback cannot be forcibly interrupted.

The host-installed WaveLabBoundary must supply a trusted observer outside the candidate realm. Numerical probes call candidate exports; control cases must drive actual DOM actions and inspect state externally, including invalid input retention/blocked controls and hidden-page pausing. Build observation must independently syntax-check both modules, reject network resources and enumerate/hash exactly the four emitted assets. An observer must not convert a project-authored JSON or stdout report into these observations. The interface is programmatic host code only; there is no browser/agent endpoint to submit evidence or register a boundary.

**Execution readiness remains blocked:** no validated isolation backend is installed. The behavioral verifier deliberately has no local subprocess, Node vm, eval, worker, ordinary browser or other fallback. The supplied tests exercise a simulated trusted observer, not generated project code and not OS containment. The module is not wired into DevelopmentService completion/durable receipts yet; it cannot mark a run verified. Existing exact-file fixture verification remains for its declared narrow scope. Production integration must install and validate the observer/boundary, separate approval binding, durable reservation/evidence, cancellation and recovery before enabling a novel-code check.

A usable backend needs an ephemeral sandbox with no host credentials/network/unrelated mounts, only a read-only candidate snapshot and bounded build output, a trusted harness unavailable to candidate mutation, externally enforced time/resource/process limits and a trusted DOM driver. Validate denied filesystem/network/process actions and forged evidence, snapshot mutation, descendant cleanup and interruption. An ordinary Node subprocess is not such a boundary; Node permission flags or vm alone must not be presented as hostile-code isolation. Do not run generated project code until this backend and its separate human approval are established.

Coverage is finite. Hardcoded behavior, conditional misbehavior, host-observer defects, OS compromise and semantic properties outside the declared cases remain possible. No generic semantic equivalence or complete process-tree isolation is claimed. Original benchmark references and offline WaveLab files remain unchanged.

## Agent Room

Plain recorded messages remain visible. Known architecture fields/plans are rendered from actual stored text. Prompts, JSON, source and lengthy messages are collapsed under Original message. Structured file proposals link to Workspace Changes for inspection; that link is not application approval and does not prove an ingested proposal exists. Original text and details remain intact and React-escaped. Raw events remain in Logs. No synthetic conversation or reasoning is introduced.

## Official references

- [Responses API request contract](https://developers.openai.com/api/reference/resources/responses/methods/create)
- [Codex sandbox and approval boundaries](https://learn.chatgpt.com/docs/agent-approvals-security)
- [API/ChatGPT pricing and authentication distinction](https://learn.chatgpt.com/docs/pricing)

Validation commands/results are recorded in artifacts/proposal-boundaries/VALIDATION.md. No live calls or pushes were performed.

## Preserved benchmark findings

The original 96-trial benchmark remains an immutable baseline: 21 false acceptances, 3 false rejections and 24 operational constraint failures. The separate durable profile (27 trials) is not pooled with it. Existing forged-receipt corrections establish only their declared observer scope, not a universal trustworthy-verifier or process-isolation result. This change does not modify those references, relabel expected outcomes, or claim the new offline observer fixtures are a comparative benchmark.
