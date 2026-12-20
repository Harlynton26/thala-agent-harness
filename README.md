# THALA — Agent Harness

A modular, verification-first framework for orchestrating AI agents.

THALA is an independent, open-source TypeScript agent orchestration engine for Node.js. Phase 2A adds a reusable subprocess adapter and an optional Codex CLI integration to the evidence-based sequential engine. There are no runtime dependencies or provider SDKs. Tests and demonstrations make no model calls. MIT licensed, with owner-approved copyright notice: Copyright (c) 2026 Lynda Speece.

GitHub repository: [Harlynton26/thala-agent-harness](https://github.com/Harlynton26/thala-agent-harness). This reconciled copy is in `outputs/thala-agent-harness`, cloned with its existing history and `origin` intact. The original implementation remains in `outputs/agent-harness`. The validated Phase 1A snapshot is checkpointed locally; no push is authorized. See the [reconciliation review](docs/reconciliation.md) and [historical Phase 0 review](docs/phase-1a-review.md).

## Run and test

Use Node.js 22 or newer and npm. From this directory:

```sh
npm ci
npm run typecheck
npm test
npm run demo
npm run demo:cli
```

Installation downloads development dependencies. Tests and the demonstration run offline without credentials. Tests compile TypeScript and use Node's built-in test runner. The demo assigns a draft to a planner, verifies its exact mock output, then hands it to a reviewer whose output must meet two explicit criteria. It uses a five-second run budget and one-second task budgets. Collected results and verification evidence are JSON on stdout. Content-free lifecycle events are JSON Lines on stderr.

`npm run demo:cli` launches only the included offline Node.js worker. Two CLI agents exchange an independently verified handoff; results include bounded subprocess diagnostics. It does not launch Codex or any external agent, install software, or contact an AI provider.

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

Lifecycle logs include run/task/agent IDs and failure classification. Evidence, prompts, output, subprocess diagnostics, arguments, and environment values are excluded from default logs. Returned results may contain sensitive output; applications control access and must redact before logging them elsewhere. No persistent store is implemented.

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
  index.ts          Public exports
examples/demo.ts    Two-agent demonstration with evidence
examples/cli-demo.ts Offline subprocess demonstration
examples/offline-cli-worker.ts
test/
  engine.test.ts
  verification.test.ts
  reliability.test.ts
  subprocess.test.ts
  codex-cli.test.ts
  fixtures/cli-fixture.ts
docs/
  architecture.md
  phase-1a-review.md
  reconciliation.md
  reliability.md
  cli-integration.md
```

The `.gitignore` excludes credentials, environment files, local state, logs, dependencies, and generated artifacts. The dependency lockfile is included. No remote or commit is created by the run commands.

## Migration from Phase 0

`Agent.verify` has been removed. Existing agent objects may still contain that property, but the registry discards it and orchestration never calls it. Add `acceptanceCriteria` to every task and pass a separately configured `VerificationEngine` as the orchestrator's third constructor argument. Failed tasks now include `failureKind`; the old `{ passed, reason }` verification shape has been replaced with an aggregate report containing evidence per criterion.

## Limitations and next steps

Text equality and substring checks establish only their stated properties. They do not prove factual correctness, plan quality, or that an agent performed work. A substring check can be satisfied by an otherwise incorrect response. The demonstration tests a known mock output contract, not a real planning or review capability.

Verifiers are trusted application code. Structural evidence validation cannot establish that a custom verifier is honest, independent in its reasoning, or deterministic. Agents see their criteria. Freezing policy and report snapshots prevents ordinary mutation and self-report bypass, but this is not a security sandbox against hostile JavaScript running in the same process. Independent execution means verifiers can be invoked without agents; it does not mean process isolation.

Without a deadline or caller cancellation, a hanging agent or verifier still blocks the run. Non-cooperative work can continue after the harness stops waiting and can keep the process alive. There are no retries, persistence, process isolation, or size limits. Evidence can duplicate output per criterion and increase memory use. Registered agents and verifiers are shared instances; overlapping runs require reentrant implementations. The demo stream sink does not guarantee durable writes or implement backpressure management.

There are no direct model API integrations, RAG, persistent memory, automatic retries, UI, distributed workers, or added runtime dependencies. The Codex CLI adapter is optional and disabled for task submission until explicit owner approval. Working-directory approval is not an OS sandbox; read-only enforcement depends on the selected agent and its provider controls. Windows termination covers only the direct child. Recommended future work includes vetted read-only protocols for other CLIs, stronger domain-specific verifiers, and OS-backed process containment. Phase 1A and Phase 1B are preserved in local checkpoints `0306c83` and `8e7e900`. GitHub publication is not authorized.
