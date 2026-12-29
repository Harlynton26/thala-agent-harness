# THALA

### The Harness for Agentic Learning and Autonomy

**Verification-first agent orchestration. Independent evidence. Reproducible evaluation.**

THALA is an open-source, provider-independent AI agent harness designed for controlled execution, independent verification, and evidence-backed task acceptance, with particular relevance to scientific, mathematical, and computational workflows.

Built in TypeScript for Node.js, THALA combines a dependency-free orchestration core with an optional local React application. Rather than treating an agent's reported success as proof of completion, THALA evaluates results against independently established verification contracts and observable evidence.

## Validation at a glance

| Metric | Result |
|---|---:|
| Passing regression tests | 652 |
| Regression failures | 0 |
| Explicit test skips | 1 |
| Supported benchmark trials | 72 |
| Correct acceptances | 21 |
| Correct rejections | 28 |
| Observed false acceptances | 0 |
| Observed false rejections | 0 |
| Unresolved outcomes | 23 |

The supported benchmark retains unresolved outcomes and indeterminate overall error rates. Historical benchmark findings are preserved independently.

[Full reliability assessment](docs/reliability-remediation.md) · [Verification architecture](docs/verified-execution.md) · [Benchmark methodology](docs/supported-reliability-profile.md)

## Project objectives

- Establish independent verification rather than relying on agent self-assessment.
- Support reproducible scientific and computational workflows.
- Preserve evidence provenance and execution history.
- Prevent unauthorized and duplicate logical operations.
- Maintain provider independence and explicit human oversight.
- Report uncertainty and verification limitations transparently.

  ## THALA in Action

The following screenshots demonstrate THALA's local interface using
controlled offline agents and predefined verification references.

### Workflow Orchestration

Configure sequential agents, task dependencies, handoffs, and
independently established acceptance criteria.

![THALA Workflow Orchestration](docs/screenshots/thala-workflow.png)

### Independent Verification

THALA evaluates candidate responses against explicit acceptance
criteria and records the evidence supporting each decision.

![Successful Verification](docs/screenshots/thala-verification-pass.png)

### Incorrect Result Detection

An intentionally incorrect agent response is rejected when it fails
to match the established reference. The failed workflow demonstrates
the expected verification behavior.

![Verification Rejection](docs/screenshots/thala-verification-reject.png)

<details>
<summary><strong>Explore additional interface screenshots</strong></summary>

### Agent Registry

Configure agent identities, provider assignments, and portable
agent definitions.

![Agent Registry](docs/screenshots/thala-agent-registry.png)

### Provider Connections

Review supported integrations, connection readiness, and
authorization requirements.

![Provider Connections](docs/screenshots/thala-provider-connections.png)

### Controlled Workspace

Manage approved project directories and workspace access boundaries.

![Controlled Workspace](docs/screenshots/thala-workspace.png)

</details>

---

## Implemented capabilities

- Configurable agents, teams and sequential workflows with explicit tasks, handoffs and acceptance criteria. Versioned JSON import/export includes validation, compatibility preview and separately reviewed activation; importing never authorizes execution.
- Independent deterministic verification, evidence provenance and explicit execution/verification failure outcomes. Cancellation and task/run deadlines also cover verification; late responses cannot complete expired work or trigger handoffs.
- Durable local history, evidence and logical-operation reservations. Interrupted or ambiguous operations require reconciliation instead of automatic replay. Legitimate repeats need distinct operation identities.
- Optional bounded subprocess and text-only HTTP adapters. Offline mocks and injected HTTP fixtures work without credentials or paid calls.
- A local application with Workflows, Agent Room, Workspace and Settings. The Agent Room presents recorded conversations, handoffs, verification, run history and logs. Sea Glass, Obsidian and persistent System/Light/Dark preferences are supported.
- Approved-directory file browsing, exact-content human-approved change proposals, stale-file checks, and durable application records. Agents do not receive unrestricted file-write permission.
- Read-only Git inspection and separately reviewed staging, local commits and destination/branch/commit-bound push approvals. Git mutations are disabled until host policy enables them; no force-push or automatic push.
- Explicitly approved localhost Preview origins. Users start servers separately; THALA respects browser embedding policies and does not launch arbitrary commands.

## Quick start: offline local application

Use Node.js **22.12+ (22.x) or 24+** and npm for the full application and tests. The core manifest permits Node 22+, but the locked interface development tools require the narrower versions above. Install from the repository root:

```sh
npm ci
npm ci --prefix command-center
npm run center
```

Open **http://127.0.0.1:4173** using that exact address. The server binds to loopback. Stop with Ctrl+C. Installation downloads locked dependencies; ordinary offline demonstrations require no provider credentials or inference calls. The optional interface has React runtime dependencies; the core has none. Both packages are private to prevent accidental npm publication.

Start with the predefined offline survey in Workflows. Inspect the actual messages, handoffs and verification in Agent Room. The verification challenge intentionally returns an incorrect candidate and must fail. Configure agents in Agent Room → Agent Registry; define task sequences in Workflows. Settings separates Appearance, Provider Connections, and Permissions and Execution.

A fresh clone has no approved external workspace, Preview port, live provider grant or enabled Git mutation policy. Host-owned ignored local policy must be configured explicitly; see [Workspace and Preview](docs/workspace-preview.md), [controlled changes](docs/controlled-changes.md), [controlled Git](docs/controlled-git.md) and [provider setup](docs/provider-connections.md). Local execution history lives under ignored `.state/`. Do not commit local policy, credentials or history.

## Provider support and authorization

| Adapter | Implemented support | Important boundary |
| --- | --- | --- |
| Offline | Mock agents and local/in-memory fixtures | Simulation, not real model reasoning |
| OpenAI API | Text-only Responses API | Explicit model/token limits and separate environment-only API authentication |
| OpenRouter API | Pinned proposal-only free-model protocol | Fresh host-reviewed zero-price quote, zero price ceilings, no paid fallback; availability is not guaranteed |
| Gemini API | Optional text/JSON generateContent | Explicit supported model and separate environment credential; not Gemini CLI |
| Ollama API | Optional non-streaming local JSON proposals | One approved local origin and already installed, host-reviewed local model; no installation/cloud management |
| Codex CLI | Core read-only subprocess adapter | Not enabled for live development in the local application: execution-boundary requirements remain unresolved |

Configured does not mean connected or tested. Loading Settings does not probe providers. Every live proposal run needs fresh, scoped authorization, a request budget and deadlines. API credentials come only from the server environment, never portable definitions or the browser. CLI login does not authenticate API adapters. Imports cannot install adapters, grant executable permissions or create trusted verification authority. No automatic retries or autonomous model tool calls are provided by the HTTP adapters.

Proposal generation is separate from applying files and executing project code. File application, host-configured functional checks, local commits and pushes each retain their own approvals. See [proposal/verification boundaries](docs/proposal-verification-boundaries.md), [provider connections](docs/provider-connections.md), [API adapters](docs/api-adapters.md), [OpenRouter pricing safeguards](docs/openrouter-free-proposals.md) and [CLI integration](docs/cli-integration.md). The earlier owner-authorized one-shot Codex smoke test is historical and grants no new permission.

## Core use and architecture

The engine is usable without the browser or provider SDKs. Build with `npm run build`, then import the public API from `dist/src/index.js`. Applications register agents and independently selected verifiers, supply explicit task criteria, and invoke `SequentialOrchestrator.run`. Agent-reported success is candidate data, never completion authority.

```text
src/                    Core contracts, orchestrator, verification, history, adapters
command-center/src/     React application and persistent navigation shell
command-center/server/  Loopback server, host policy, proposals and controlled Git
examples/               Offline core, adapter and configuration demonstrations
benchmark/              Offline scenarios, references and preserved baselines
test/                   Core and adapter regression tests
docs/                   Architecture, setup, findings and security boundaries
```

For completion requiring mandatory host authority, use the explicit [verified-execution profile](docs/verified-execution.md). It binds independently read file-state evidence to exact attempts and requires durable operation safeguards. The legacy engine remains a criterion-contract API; its success is not general semantic proof. [Separate supported-profile benchmarks](docs/supported-reliability-profile.md) retain indeterminate and blocked-valid results instead of claiming an all-green score.

See [architecture](docs/architecture.md), [adapter/Agent Room configuration](docs/agent-room.md), [portable definitions](docs/agent-definitions.md), [execution reliability](docs/reliability.md) and [durable history](docs/execution-history.md). Functional acceptance must be established independently of imported agent criteria and agent-authored tests.

## Validation and offline demonstrations

```sh
npm run typecheck
npm test
npm run center:build
npm run center:test
npm run demo
npm run demo:cli
npm run demo:api
npm run demo:openrouter
npm run demo:configuration
```

The CLI demo runs the included Node fixture, not an installed AI agent. API demos use injected offline transports and make no HTTP inference requests. Git integration tests require an existing approved absolute Git executable through `THALA_TEST_GIT`; on PowerShell:

```powershell
$env:THALA_TEST_GIT = (Get-Command git).Source
npm run center:test
```

Native link-boundary fixtures may require Windows Developer Mode or an appropriately authorized test environment; restricted sandbox failures must not be reported as passing. Run timing-sensitive suites serially. Disposable Git demos use local bare fixtures, not GitHub. Review each demo's documented scope before invocation.

The latest interface checkpoint passed **599 tests** (312 core, 191 server, 96 UI), strict type checks, production builds and 60 responsive checks in both themes at 1920, 1440, 1280, 1024, 768 and 390 px. These are recorded checkpoint results, not a guarantee about every platform or future commit. See [validation and retained failed attempts](docs/usability-refinement.md).

```sh
npm run benchmark
npm run benchmark:compare
npm run benchmark:history
```

Benchmark commands can intentionally exit nonzero while findings remain. The original immutable Phase 3B baseline has 32 scenarios × three trials and records 24 false acceptances, three false rejections and 24 overlapping operational constraint failures. The preserved Phase 3C.1 rerun records 21 false acceptances, three false rejections and 24 operational failures against the unchanged original references. Updated hardening and durable profiles are separate populations; they do not erase the original findings. See [benchmark methodology and sources](docs/reliability-benchmark.md), [verification hardening](docs/verification-hardening.md) and [history/recovery](docs/execution-history.md).

## Known limitations

- Text comparisons and schema checks prove only their explicit properties, not general semantic correctness. Arbitrary host verifier/observer code remains trusted; structured receipts alone do not make a dishonest observer independent.
- The documented forged receipt path was hardened with host-observed evidence. Novel WaveLab behavioral verification still requires a validated project-execution boundary; no ready-to-use hostile-code isolation backend is available. See [readiness review](docs/functional-readiness.md) and [isolation investigation](docs/project-isolation-investigation.md).
- Cancellation cannot forcibly terminate arbitrary synchronous code, reverse external effects or guarantee complete process-tree cleanup. Windows direct-child and POSIX best-effort process-group limitations remain.
- Filesystem checks do not eliminate all OS races. Local history is not tamper-proof storage, and reservations cannot guarantee exactly-once external side effects. Interrupted or partially applied work may require human reconciliation.
- Git inspection is bounded. Omitted/unsupported staged content prevents commit approval; very large catalogs or diffs may still fail closed. Hooks, filters and repository configuration are execution boundaries, not ordinary data.
- Live API availability, model compatibility, account quotas and pricing require fresh review. There is no general sandbox, RAG, distributed execution, automatic retry system or persistent semantic memory.

## License and project status

[MIT](LICENSE), Copyright (c) 2026 Lynda Speece. THALA is developed locally; this README does not authorize publication or live execution. [The synchronization audit](docs/git-synchronization-audit.md) records history preservation, disclosure findings and the proposed push/merge strategy. Historical phase reports describe their own checkpoints and may refer to superseded UI names or earlier limitations.


## Numerical verification and contributing

The bounded JSON schema subset now includes `number` alongside exact safe `integer` fields.
`number.collection` compares ordered vectors and rectangular matrices against host-established
references with explicit tolerances and bounded evidence. See
[numerical verification](docs/numerical-verification.md) for precision limits and examples,
[CONTRIBUTING](CONTRIBUTING.md) for source conventions, and
[manual validation](docs/numerical-validation-powershell.md) for pending local checks.
These comparisons do not establish domain-specific scientific correctness.
