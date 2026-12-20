# THALA — Agent Harness

A modular, verification-first framework for orchestrating AI agents.

THALA is an independent, open-source TypeScript agent orchestration engine for Node.js. Phase 1A adds evidence-based verification to the sequential Phase 0 engine. It has no runtime dependencies, graphical interface, provider SDK, or paid API calls. MIT licensed, with owner-approved copyright notice: Copyright (c) 2026 Lynda Speece.

GitHub repository: [Harlynton26/thala-agent-harness](https://github.com/Harlynton26/thala-agent-harness). This reconciled copy is in `outputs/thala-agent-harness`, cloned with its existing history and `origin` intact. The original implementation remains in `outputs/agent-harness`. The validated Phase 1A snapshot is checkpointed locally; no push is authorized. See the [reconciliation review](docs/reconciliation.md) and [historical Phase 0 review](docs/phase-1a-review.md).

## Run and test

Use Node.js 22 or newer and npm. From this directory:

```sh
npm ci
npm run typecheck
npm test
npm run demo
```

Installation downloads development dependencies. Tests and the demonstration run offline without credentials. Tests compile TypeScript and use Node's built-in test runner. The demo assigns a draft to a planner, verifies its exact mock output, then hands it to a reviewer whose output must meet two explicit criteria. Collected results and verification evidence are JSON on stdout. Content-free lifecycle events are JSON Lines on stderr.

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

A custom `Verifier` implements `id` and `async verify({ criterion, output })`. Its result must contain a boolean `passed`, a nonblank `reason`, and at least one evidence entry with a nonblank `description` and string `expected` and `actual` observations. Empty observed strings are valid evidence when an output is empty. The engine validates and copies results, rather than accepting arbitrary success-shaped objects. See [verification.ts](src/verification.ts) and [verification tests](test/verification.test.ts).

Reports record criterion and verifier IDs, `passed`, `failed`, or `error` for each criterion, reasons, and evidence. Malformed results use `invalid_result`; thrown verifier errors use `verifier_error`. Neither can complete a task. All criteria run sequentially, even after a rejected or errored check, to collect diagnostics. Reports are frozen snapshots.

## Execution behavior

The engine validates and snapshots the entire plan before logging or execution. Invalid tasks, agents, criteria, or verifier references reject the promise without executing work. Task input and output remain strings. An optional `handoffFrom` names an earlier task; only successfully verified output is handed off.

Results retain `succeeded`, `failed`, and `skipped` task statuses. Failed tasks distinguish `failureKind: 'execution'` from `failureKind: 'verification'`. Verification failures preserve candidate output and the full report. Execution errors never invoke verification. Either failure stops further task execution and marks remaining tasks skipped. Logger failures still reject the run, and may happen after agent side effects.

Lifecycle logs include run/task/agent IDs and failure classification. Evidence, prompts, outputs, and error strings remain in returned results rather than default logs; applications decide whether to retain those potentially sensitive values. No persistent store is implemented.

## Repository structure

```text
src/
  types.ts          Public agent, task, model, verifier, and result contracts
  registry.ts       Agent validation and lookup
  orchestrator.ts   Preflight validation and sequential execution
  verification.ts   Criterion validation, verification engine, deterministic checks
  logging.ts        JSON Lines and in-memory sinks
  mock.ts           Offline model adapter and agents
  index.ts          Public exports
examples/demo.ts    Two-agent demonstration with evidence
test/
  engine.test.ts
  verification.test.ts
docs/
  architecture.md
  phase-1a-review.md
  reconciliation.md
```

The `.gitignore` excludes credentials, environment files, local state, logs, dependencies, and generated artifacts. The dependency lockfile is included. No remote or commit is created by the run commands.

## Migration from Phase 0

`Agent.verify` has been removed. Existing agent objects may still contain that property, but the registry discards it and orchestration never calls it. Add `acceptanceCriteria` to every task and pass a separately configured `VerificationEngine` as the orchestrator's third constructor argument. Failed tasks now include `failureKind`; the old `{ passed, reason }` verification shape has been replaced with an aggregate report containing evidence per criterion.

## Limitations and next steps

Text equality and substring checks establish only their stated properties. They do not prove factual correctness, plan quality, or that an agent performed work. A substring check can be satisfied by an otherwise incorrect response. The demonstration tests a known mock output contract, not a real planning or review capability.

Verifiers are trusted application code. Structural evidence validation cannot establish that a custom verifier is honest, independent in its reasoning, or deterministic. Agents see their criteria. Freezing policy and report snapshots prevents ordinary mutation and self-report bypass, but this is not a security sandbox against hostile JavaScript running in the same process. Independent execution means verifiers can be invoked without agents; it does not mean process isolation.

There are no deadlines, cancellation, retries, persistence, or size limits. A hanging agent or verifier blocks the run. Evidence can duplicate output per criterion and increase memory use. Registered agents and verifiers are shared instances; overlapping runs require reentrant implementations. The demo stream sink does not guarantee durable writes or implement backpressure management.

There are no external AI providers, RAG, persistent memory, autonomous tools, UI, distributed workers, or added runtime dependencies. Recommended future work is stronger domain-specific deterministic verifiers, then cancellation and deadlines. Phase 1B follows the validated local Phase 1A checkpoint. The owner has approved the MIT license; GitHub publication is not authorized.
