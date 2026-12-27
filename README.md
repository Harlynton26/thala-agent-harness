# THALA — Agent Harness

A modular, verification-first framework for orchestrating AI agents.

THALA is an independent, open-source TypeScript agent orchestration engine for Node.js. It supports mock agents, subprocess/CLI agents, and optional HTTP model adapters while preserving independent verification. There are no runtime dependencies or provider SDKs. Tests and demonstrations make no model calls. MIT licensed, with owner-approved copyright notice: Copyright (c) 2026 Lynda Speece.

GitHub repository: [Harlynton26/thala-agent-harness](https://github.com/Harlynton26/thala-agent-harness). This reconciled copy is in `outputs/thala-agent-harness`, cloned with its existing history and `origin` intact. The original implementation remains in `outputs/agent-harness`. The validated Phase 1A snapshot is checkpointed locally; no push is authorized. See the [reconciliation review](docs/reconciliation.md) and [historical Phase 0 review](docs/phase-1a-review.md).

## Durable local execution history

Optional local history preserves execution/verification evidence and reserves host-identified non-repeatable operations before dispatch. Interrupted or ambiguous work requires reconciliation; no automatic retries or exactly-once external guarantee. No runtime dependency was added. See [configuration, failure attribution and recovery boundaries](docs/execution-history.md). Run `npm run demo:history` and `npm run benchmark:history`; benchmark exit 1 retains unresolved original findings.

## Local Agent Room

**Workspace and Preview:** browse the approved repository read-only and connect explicitly approved per-workspace localhost servers. The local owner approved `http://127.0.0.1:5173`; the ignored host policy records that grant, while a fresh clone approves no preview ports. Start development servers separately. See [approval setup, boundaries, architecture and limitations](docs/workspace-preview.md). The viewer stays read-only. A separate [controlled change proposal flow](docs/controlled-changes.md) requires explicit human approval before file writes; CLI permissions stay read-only. No process-launch endpoint or expanded agent access is provided.

**Git:** inspect branch, remotes and staged/unstaged changes; review file-specific staging and local commits; approve pushes separately for an exact repository, branch and commit. Mutations default to disabled until host policy enables a workspace. Existing authentication is used only for an explicitly approved push. See [setup, execution boundaries, recovery and offline validation](docs/controlled-git.md). `npm run demo:git` uses only disposable local/bare fixtures with `THALA_TEST_GIT` configured; it never contacts GitHub.

The optional React/TypeScript/Vite interface lives in its own `command-center/` package. The core still has zero runtime dependencies and can be used directly without installing the interface. Configure agents and sequential workflows, inspect actual requests/responses and verification in the Agent Room, and continue or cancel at declared review boundaries. The loopback application uses durable local history and enables only offline connections; CLI and HTTP integrations remain disabled.

```sh
npm ci
npm ci --prefix command-center
npm run center:test
npm run center
```

Open **http://127.0.0.1:4173** using that exact address. `npm run center` builds both packages and starts the loopback-only server. Stop it with Ctrl+C. Launch the signal survey for three independently verified tasks and two handoffs, or select the verification challenge to observe an incorrect nonempty response fail acceptance and block the final agent. Cancel run uses the engine's AbortSignal, including during verification. These are offline simulations, with actual engine events and measured durations rather than live provider executions.

See [Agent Room configuration, adapter development, security and recovery](docs/agent-room.md) and [ACP compatibility research](docs/acp-compatibility.md). Phase 3C.2 is checkpointed locally as `d223971`; nothing has been pushed. `npm run demo:configuration` demonstrates the provider-neutral configuration API offline.

## Run and test

Use Node.js 22 or newer and npm. From this directory:

```sh
npm ci
npm run typecheck
npm test
npm run demo
npm run demo:cli
npm run demo:api
```

Installation downloads development dependencies. Tests and the demonstration run offline without credentials. Tests compile TypeScript and use Node's built-in test runner. The demo assigns a draft to a planner, verifies its exact mock output, then hands it to a reviewer whose output must meet two explicit criteria. It uses a five-second run budget and one-second task budgets. Collected results and verification evidence are JSON on stdout. Content-free lifecycle events are JSON Lines on stderr.

`npm run demo:cli` launches only the included offline Node.js worker. Two CLI agents exchange an independently verified handoff; results include bounded subprocess diagnostics. It does not launch Codex or any external agent, install software, or contact an AI provider.

`npm run demo:api` uses an injected in-memory OpenAI response fixture through the HTTP adapter, orchestration, exact verification, and handoff pipeline. It needs no credentials, account, credits, or paid service and makes no HTTP request.

## Reliability Benchmark (Phase 3B)

Run `npm run benchmark` for 32 fixed offline scenarios, three isolated repetitions each. It writes machine-readable JSON and a human-readable report to `artifacts/reliability-benchmark/`. Exit 1 deliberately exposes false acceptance/rejection and unmet safety objectives; the current implementation is not expected to satisfy every reference. It makes no model calls and adds no runtime dependencies. See [benchmark methodology, research sources, outcomes, metrics, and limitations](docs/reliability-benchmark.md).

Phase 3A and its reviewed connection recovery are checkpointed locally as `a15291f`; reconnect is manual and does not replay workflows. Keep the local server process running while using the interface.

## Verification and handoff hardening (Phase 3C.1)

Host-owned task policies can require established criteria and receiver handoff contracts. Explicit decimal, normalization and closed-schema verifiers avoid implicit semantic guesses. Evidence is bound to its observed subject and carries engine-generated provenance; unavailable evidence and opaque predicates require human review under strict policies. Legacy custom verifiers remain an explicitly unattested trust boundary.

Run `npm run demo:hardening` and `npm run benchmark:compare`. The comparison preserves original cases and reports remaining false acceptances/rejections and operational failures; exit 1 is expected while findings remain. The immutable Phase 3B baseline is checkpointed as `5013bc7` under `benchmark/baselines/phase-3b`. See [hardening API, root causes, limits and results](docs/verification-hardening.md).

## HTTP model adapters

`HttpTransport` separates HTTP delivery from provider-specific encoding. `HttpModelAdapter` owns authorization, environment-only authentication, request/response bounds, deadlines, cancellation, and safe errors. `OpenAIAdapter` supplies the text-only Responses API protocol. `AdapterAgent` works with either CLI or HTTP adapters; the engine remains independent of providers.

The model is explicitly selected in `AgentConfig.model` (or `ModelRequest.model` for direct calls). Generation configuration requires `maxOutputTokens`; optional `temperature` and `topP` are validated and forwarded only when supplied. The native HTTP transport is live and disabled until `allowLiveRequests: true` is deliberately set after separate owner authorization. No live API request is authorized by this implementation task or by the earlier one-shot CLI test.

API authentication uses only `OPENAI_API_KEY`, or an explicitly named environment variable. CLI login, saved CLI tokens, `CODEX_API_KEY`, and CLI profiles are never used as fallbacks. Keys are read per authorized request, not cached or persisted. Requests, Authorization headers, response bodies, and provider exception messages are excluded from diagnostics and lifecycle logs. Offline transports need no key and receive no Authorization header.

Responses provide candidate text plus normalized available token counts and `execution.kind: 'http'` diagnostics. They still require independent task verification. Tools are disabled; tool-call outputs, refusals, incomplete output, malformed responses, and unexpected content types fail closed. There are no retries, automatic continuations, credit purchases, or redirect following. See [API architecture, configuration, and limitations](docs/api-adapters.md).

## CLI agents

`AdapterAgent` wraps the existing `ModelAdapter` contract. `CliModelAdapter` combines a trusted read-only `CliProtocol` with `SubprocessExecutor`. Applications explicitly select an absolute executable, structured arguments, and exact approved working directories. Prompts should be sent on stdin. There is no shell-string execution or implicit executable lookup.

The optional `CodexCliAdapter` sends tasks only when constructed with `allowProviderCalls: true`, reflecting prior owner approval. It probes version/help first, fixes the task sandbox to `read-only`, parses JSONL as untrusted candidate data, and preserves provider permission controls. No approval-bypass, trust-granting, rule-skipping, or automatic-approval flags are added. One subsequent owner-authorized live smoke test passed; see the [sanitized report](docs/live-smoke-report.md). That one-shot authorization is consumed and does not authorize future provider calls.

See [CLI integration and limitations](docs/cli-integration.md) for the full configuration, environment policy, checked Codex versions, Windows behavior, termination limits, and extension points for Gemini CLI, Claude Code, and future model APIs.

## Verification API

Applications supply agents, task criteria, verifiers, and a log sink. Only the application decides which verifiers are registered. The agent executes a task and returns text; it cannot supply its own completion or verification status.

```ts
import {
  AgentRegistry, MockAgent, MockModelAdapter, MemoryLogger,
  SequentialOrchestrator, VerificationEngine, textEqualsVerifier,
} from './src/index.js';

const agents = new AgentRegistry();
agents.register(new MockAgent(
  { id: 'writer', description: 'Offline writer', model: 'mock' },
  new MockModelAdapter(),
));
const checks = new VerificationEngine([textEqualsVerifier]);
const acceptanceCriteria = [{
  id: 'draft-contract',
  description: 'Draft matches the agreed mock response',
  verifierId: 'text.equals',
  expected: '[mock] Write: hello',
}];
const engine = new SequentialOrchestrator(agents, new MemoryLogger(), checks);
const result = await engine.run([{
  id: 'draft', agentId: 'writer', instruction: 'Write', input: 'hello',
  acceptanceCriteria,
}]);

// Independently recheck a candidate without invoking an agent or model:
const report = await checks.verify(acceptanceCriteria, '[mock] Write: hello');
```

Import the same API from `dist/src/index.js` after `npm run build` in a JavaScript application. Only the demonstration interacts with process stdout, stderr, or exit codes.

Each task requires at least one acceptance criterion with a unique ID within that task, a description, a registered verifier ID, and nonblank expected text. Every criterion must pass. `text.equals` compares the full output exactly; `text.includes` checks for a required substring. Both are deterministic, case-sensitive, and do not normalize whitespace.

A custom `Verifier` implements `id` and `async verify({ criterion, output, signal })`. Its result must contain a boolean `passed`, a nonblank `reason`, and at least one evidence entry with a nonblank `description` and string `expected` and `actual` observations. Empty observed strings are valid evidence when an output is empty. The engine validates and copies results, rather than accepting arbitrary success-shaped objects. See [verification.ts](src/verification.ts) and [verification tests](test/verification.test.ts).

Reports record criterion and verifier IDs, per-criterion status, reasons, and evidence. Malformed results use `invalid_result`; thrown verifier errors use `verifier_error`. Neither can complete a task. Criteria run sequentially after ordinary failures to collect diagnostics. Cancellation or expiry interrupts the current check and skips the rest, preserving earlier evidence. Reports are frozen snapshots.

## Execution behavior

The engine validates and snapshots the entire plan before logging or execution. Invalid tasks, agents, criteria, or verifier references reject the promise without executing work. Task input and output remain strings. An optional `handoffFrom` names an earlier task; only successfully verified output is handed off.

Results retain `succeeded`, `failed`, `skipped`, `cancelled`, and `timed_out` task statuses. Failed tasks distinguish `failureKind: 'execution'` from `failureKind: 'verification'`. Verification failures preserve candidate output and the full report. CLI agents can additionally return a structured response with subprocess metadata; ordinary string-returning agents still work. Execution errors never invoke verification. Failure, cancellation, or expiry stops further task execution and marks remaining tasks skipped. Logger failures still reject the run, and may happen after agent side effects.

Lifecycle logs include run/task/agent IDs and failure classification. Evidence, prompts, output, subprocess diagnostics, HTTP headers/bodies, arguments, and environment values are excluded from default logs. Returned results may contain sensitive model output; applications control access and must redact before logging them elsewhere. No persistent store is implemented.

## Cancellation and deadlines

```ts
const controller = new AbortController();
const pending = engine.run([{
  id: 'draft', agentId: 'writer', instruction: 'Write', input: 'hello',
  acceptanceCriteria, timeoutMs: 1_500, // Overrides the default task budget.
}], { signal: controller.signal, timeoutMs: 5_000, taskTimeoutMs: 1_000 });
controller.abort();
const cancelled = await pending;

// Standalone verification also supports cancellation and a total verification budget.
const checked = await checks.verify(acceptanceCriteria, '[mock] Write: hello', {
  timeoutMs: 1_000,
});
```

All budgets include verification, use a monotonic clock, and do not reset at each criterion. Task budgets start when the task is scheduled; the run budget covers all tasks after preflight validation. The earlier task/run deadline wins. Budgets are optional integers from 0 to 2,147,483,647 milliseconds; zero expires immediately. No budget means no deadline.

Agents receive `execute(task, handoff, { signal })`; verifiers receive a signal in their context, and mock agents forward it to model adapters. Implementations should pass it to cancellable asynchronous APIs, check `signal.throwIfAborted()`, and clean up resources they own. Existing agents and verifiers with fewer parameters continue to work, but cannot cooperate until updated.

The harness stops waiting for non-cooperative asynchronous operations and discards their late output. It cannot forcibly terminate arbitrary synchronous code, undo side effects, or close resources owned by agents/verifiers. Deadlines are checked again when control returns, so overdue responses cannot complete a task or trigger handoffs. See [execution reliability](docs/reliability.md) for race, logging, cleanup, and outcome semantics.

## Repository structure

```text
src/
  types.ts          Public agent, task, model, verifier, and result contracts
  registry.ts       Agent validation and lookup
  orchestrator.ts   Preflight validation and sequential execution
  execution-control.ts Internal cancellation, deadline, and promise lifecycle guard
  verification.ts   Criterion validation, verification engine, deterministic checks
  logging.ts        JSON Lines and in-memory sinks
  mock.ts           Offline model adapter and agents
  adapter-agent.ts  Provider-neutral adapter bridge and diagnostic errors
  subprocess.ts     Bounded native subprocess transport
  cli-adapter.ts    Reusable CLI protocol adapter
  codex-cli.ts      Optional read-only Codex integration
  http-transport.ts Injectable HTTP transport and native fetch implementation
  http-model-adapter.ts Provider-neutral HTTP model adapter and policy
  openai-api.ts     Optional text-only OpenAI Responses API protocol
  index.ts          Public exports
examples/demo.ts    Two-agent demonstration with evidence
examples/cli-demo.ts Offline subprocess demonstration
examples/offline-cli-worker.ts
examples/api-demo.ts Offline HTTP fixture demonstration
test/
  engine.test.ts
  verification.test.ts
  reliability.test.ts
  subprocess.test.ts
  codex-cli.test.ts
  fixtures/cli-fixture.ts
  http-api.test.ts
  fixtures/http-fixtures.ts
docs/
  architecture.md
  phase-1a-review.md
  reconciliation.md
  reliability.md
  cli-integration.md
  api-adapters.md
```

The `.gitignore` excludes credentials, environment files, local state, logs, dependencies, and generated artifacts. The dependency lockfile is included. No remote or commit is created by the run commands.

## Migration from Phase 0

`Agent.verify` has been removed. Existing agent objects may still contain that property, but the registry discards it and orchestration never calls it. Add `acceptanceCriteria` to every task and pass a separately configured `VerificationEngine` as the orchestrator's third constructor argument. Failed tasks now include `failureKind`; the old `{ passed, reason }` verification shape has been replaced with an aggregate report containing evidence per criterion.

## Limitations and next steps

Text equality and substring checks establish only their stated properties. They do not prove factual correctness, plan quality, or that an agent performed work. A substring check can be satisfied by an otherwise incorrect response. The demonstration tests a known mock output contract, not a real planning or review capability.

Verifiers are trusted application code. Structural evidence validation cannot establish that a custom verifier is honest, independent in its reasoning, or deterministic. Agents see their criteria. Freezing policy and report snapshots prevents ordinary mutation and self-report bypass, but this is not a security sandbox against hostile JavaScript running in the same process. Independent execution means verifiers can be invoked without agents; it does not mean process isolation.

Without a deadline or caller cancellation, a hanging agent or verifier still blocks the run. Non-cooperative work can continue after the harness stops waiting and can keep the process alive. Persistence is opt-in through the local history store. There is no automatic retry or complete process isolation; supported adapters impose explicit bounds, while arbitrary in-process agents can still consume unbounded resources. Evidence can duplicate output per criterion and increase memory use. Registered agents and verifiers are shared instances; overlapping runs require reentrant implementations. The demo stream sink does not guarantee durable writes or implement backpressure management.

There is no RAG, persistent memory, automatic retry system, distributed worker, or added core runtime dependency. Both live CLI and live HTTP model use require explicit owner authorization. HTTP behavior is validated only with offline fixtures; actual provider compatibility, credentials, quotas, parameter support, and billing remain untested. Cancellation cannot guarantee that a provider stops computation or incurs no cost. Working-directory approval is not an OS sandbox; CLI permissions and Windows direct-child/POSIX best-effort termination limitations are unchanged. Phase 1A, Phase 1B, and Phase 2A are preserved in local checkpoints `0306c83`, `8e7e900`, and `364f53f`. GitHub publication is not authorized.

Interface navigation and state ownership: [Application shell](docs/application-shell.md).

Agent-assisted development, scoped authorization, independent checks, and offline fixtures: [Development workflow](docs/agent-assisted-development.md).

Functional process checks do not isolate hostile project code or prove arbitrary semantic correctness. The development benchmark deliberately retains a forged-receipt false acceptance; review the workflow guide before enabling live use.

Current interface: [permanent design system](docs/DESIGN-SYSTEM.md), with four text-only primary destinations and Sea Glass (default)/Obsidian appearance preferences. The [previous design review](docs/interface-design.md) is preserved as historical validation.

Agent Registry: [versioned definitions, import/export and activation](docs/agent-definitions.md), with [first-use review and remaining usability gaps](docs/agent-registry-first-use-review.md).

Current registry controls and workflow ownership: [Registry organization](docs/registry-redesign.md). Optional Gemini and local Ollama proposal adapters, supported capabilities and host setup: [Provider connections](docs/provider-connections.md).
