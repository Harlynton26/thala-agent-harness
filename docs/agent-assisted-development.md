# Agent-assisted development

Current readiness corrections and live Codex blockers: [functional readiness review](functional-readiness.md). The validation/outstanding-finding sections below preserve the earlier phase record; the forged-receipt completion finding is superseded by the independently observed v2 policy described in that review.

Phase 4C.2 and the persistent application shell were reviewed and checkpointed locally as `99aa5ad`, after 260 core, 122 server and 55 interface tests, strict type checks and the production build passed. The owner-approved MIT notice remains `Copyright (c) 2026 Lynda Speece`. No GitHub push is authorized. The Git demo investigation and preserved log hashes are in [git-demo-investigation.md](git-demo-investigation.md).

## Architecture and authority

`DevelopmentService` coordinates the existing provider-neutral registry, sequential orchestrator, Agent Room, `ChangeService`, local history, Workspace and existing Git/Preview views. It adds no core runtime dependency or autonomous write tool. `executeFunctionalCheck` can be called independently without agents; its caller is responsible for establishing authorization. The browser receives no executable-editing or credential capability.

1. Connect an existing approved workspace. Prepare a scope containing an immutable configuration, explicit proposal/review task IDs, a review handoff, selected source hashes, independent check entrypoint hashes, model identities, output limits and deadlines.
2. Human approval of that exact digest starts offline agents, or separately authorizes live model requests. Live authorization lasts one scope, expires if not started within ten minutes, and never survives an interrupted run. Ordinary workflow launch cannot borrow this authorization. Only bounded selected source context is transmitted; it is recorded as an actual request in Agent Room.
3. Successful independent candidate/review verification permits strict JSON proposal ingestion. It does not establish project completion. Proposals cannot modify the declared independent verifier entrypoints. The full exact diff and frozen proposal digest require human approval before `ChangeService` applies files. Existing stale-version, exclusion, link/junction and durable reservation controls remain in force.
4. Applying bytes produces `awaiting_verification`. A new review binds the exact host executable/arguments, working directory, check and project file hashes, expected stdout and execution deadline. A separate human checkbox/click authorizes project-code execution. No command is accepted from the agent or browser.
5. A receipt requires exit code zero, exact host-established stdout, bounded streams, no observed cancellation/deadline, unchanged scoped files, and required durable records. `verified` means this configured functional-check contract passed for these versions; it is not a proof of arbitrary program behavior or semantic equivalence.
6. Preview connects only an already approved exact loopback origin, with no backend proxy or application launcher. Git remains a separate review flow: select specific files, approve exact staging, review the staged diff and approve a local commit, then separately approve any push bound to its destination/branch/commit. Nothing commits or pushes automatically. A functional receipt does not authorize unrelated staged content.

The mounted shell owns the development controller, so switching views does not subscribe again, restart a workflow, submit an approval, or discard a pending checkbox. Reconnection deliberately clears unchecked/checked authority in the UI and reloads durable state. Pending file/functional review can be inspected again after restart; executing/applying/verifying or unstarted scopes require reconciliation, never automatic replay. A full reload still discards unsaved form drafts.

Durable versioned state snapshots have consecutive revisions and integrity checks. Scope dispatch, each live adapter invocation, file application, functional execution and Git actions reserve identified non-repeatable operations before execution. Run/task/attempt/logical-operation identities are stored by the existing history implementation. Storage failure cannot turn a required reservation or evidence record into success. Distinct newly authorized scopes remain legitimate new requests; an interrupted scope is not silently reused. No exactly-once external-effect claim is made.

## Offline reproduction first

Use installed dependencies. In PowerShell, explicitly select native Git for disposable repository fixtures:

```powershell
$env:THALA_TEST_GIT = (Get-Command git).Source
npm run demo:development
```

This creates a temporary project with `answer.mjs`, a human-established reference of 42 and a protected check script. Fixed mock developer/reviewer agents propose 42; simulated humans inside this disposable fixture approve bytes and one check. The fixture then stages, commits and pushes only to its own temporary bare repository. No real GitHub remote, credentials, provider or paid service is used. All temporary files are cleaned up. Actual messages, handoffs, verification and Git receipts are printed.

For browser validation:

```powershell
npm run development:fixture
```

Open the printed THALA origin. This explicit test fixture also starts its own disposable loopback preview server (the production application still starts no development server). In Workflows choose the host check, enter `answer.mjs` as the source and prepare **offline development**. Review/start the scope, inspect Agent Room, approve the proposal, prepare/review/authorize the functional check, then inspect Verification. In Preview connect the fixture server: it renders `Answer: 42` from the actual changed module. Use Git for individually approved local/bare-fixture actions. Stop the fixture with Ctrl+C; its servers and files are removed. Start a fresh fixture for a fresh fixed mock example, since proposing the already-identical bytes is a no-op rejection.

## Host setup and the first authorized live workflow

No live call has been made during implementation. Installing a host connection only makes a capability available; each run still needs explicit scoped human authorization. API authentication is independent of CLI sign-in. Credentials come from a host environment variable per request and are never accepted through this interface or saved in configuration/history. Supply them through your existing secret-management mechanism, not chat or THALA forms.

Create the ignored host-owned `.state/development-host.json` only after reviewing the exact project and installed executable. Missing policy grants no live provider or project-code execution. Invalid/linked/oversized policy fails closed. Example (replace paths/model with your explicitly selected values):

```json
{
  "connections": [
    { "id": "development-api", "provider": "openai-api", "models": ["YOUR_APPROVED_MODEL"], "maxOutputTokens": 2048, "apiKeyEnvironmentVariable": "OPENAI_API_KEY" }
  ],
  "checks": [
    { "id": "project-check", "name": "Independently reviewed project check", "executable": "C:/Program Files/nodejs/node.exe", "args": ["test/thala-check.cjs"], "reviewPaths": ["test/thala-check.cjs"], "timeoutMs": 30000, "expectedStdout": "THALA_CHECK_OK\n" }
  ]
}
```

The check must be independently established and reviewed before the agents run. Declare its relevant entrypoints/dependencies in `reviewPaths`; these files become immutable approval references and cannot be proposed as changes by this coordinator. For projects that need to change their tests, use an independently owned external oracle or a separately reviewed new host policy/scope. Do not treat an agent-authored test as an independent oracle merely because it prints the expected receipt. There is no installation, npm-script discovery, shell interpolation, automatic retry or auto-launch route.

Approve the project and exact preview origin through the existing `.state/local-access.json` host policy. Approving one localhost port does not approve all ports. Reviewed local Git actions and allowed push destinations remain separately configured in `.state/git-policy.json`; see [controlled-git.md](controlled-git.md). Restart THALA and reload after host policy changes.

A complete [example configuration](../examples/development-configuration.json) is supplied for the disposable answer project. It makes no request by itself; replace its model with your approved model and review every task/reference before use. In Settings configure two agents using the installed `development-api` connection, `provider: "openai-api"`, the exact host-listed model, and existing capabilities `text-output`, `handoff-input`, `cooperative-cancellation`. Keep credentials/paths/permission fields out of this agent configuration. Add a sequential workflow with:

- A proposal task returning only `{"files":[{"path":"relative/source.ts","content":"complete replacement text"}]}`. Use established `json.schema` acceptance criteria for bounded structural validation; this does not establish functional correctness.
- A later review task with `handoffFrom` pointing to that proposal task, an explicit corresponding schema handoff contract, and independently chosen review acceptance criteria. Agent review remains an untrusted opinion; it never replaces the final functional check.

Each criterion requires a `referenceId`. For schema criteria, `expected` contains the JSON-encoded supported schema; exact review receipt criteria can use `text.equals` with `expected: "REVIEW_ACCEPT"`. Follow the existing [configuration contract](agent-room.md) and `src/configuration.ts`; schemas/limits are validated before dispatch.

Before the first real request, obtain explicit owner approval for the project, files being transmitted, provider/account/model, at most the required number of requests, per-request output-token limit and run/task deadlines. Start with a disposable project and two requests. Prepare **configured development**, inspect the frozen tasks, criteria, agent instructions, source hashes and limits, then check the live transmission approval and click **Start approved agents**. This is the permission boundary; simply selecting a model or ordinary Run workflow does not authorize transmission.

Inspect actual exchanges in Agent Room. No retries occur on authentication, rate limits, network failure, malformed JSON, failed verification or exhausted limits. Cancel explicitly if necessary. Available adapter token metadata and durations are recorded; unavailable usage is null, not zero. The request cap limits adapter invocations, not cost in currency, provider-side computation, or dishonest custom factory internals.

Review/apply the exact proposed diff. Separately approve the exact functional command only after reviewing its code and side-effect risk. Check Verification evidence, then manually start your approved application server outside THALA and connect Preview. Inspect Git's exact staged contents, approve a local commit, and obtain a new explicit owner approval before any real destination-bound push. **This implementation phase authorizes none of those real provider or GitHub operations.**

### CLI boundary

The existing Codex adapter and standalone CLI demos stay read-only and retain their provider permission controls. Live Codex connections are deliberately rejected by the new development host policy: read-only filesystem sandboxing is not a guarantee that project code cannot execute, and inherited tools/configuration require separate validation. THALA has not implemented a verified text-only/no-execution Codex mode. Do not enable it by relabeling a connection or weakening provider approvals. The text-only API path uses the existing Responses adapter with no autonomous tools. Programmatic custom `DevelopmentConnection.create` adapters are trusted host code and must enforce the same restrictions; they are not a sandbox for arbitrary JavaScript.

This boundary follows the official distinction between [sandbox limits and command approvals](https://learn.chatgpt.com/docs/agent-approvals-security) and [host/user/project configuration controls](https://learn.chatgpt.com/docs/config-file/config-reference). No new CLI flags, installation or live capability probes were performed here.

## Outstanding findings and isolation limits

The original benchmark fixtures/references and immutable baselines are unchanged. The last original-profile result retains 21 false acceptances out of 84 negative trials (25%), 3 false rejections out of 12 positive trials (25%), and 24 operational constraint failures in 96 trials. Those cases deliberately include missing host evidence/persistence policy and dishonest trusted verifiers/observers. The separate durable profile previously handled its identified reservation/recovery scenarios; it must not be pooled with the original baseline or advertised as framework superiority. Reproduce with `npm run benchmark:history`; exit 1 intentionally reports unresolved original findings rather than hiding them.

A functional process receipt is only as strong as the host oracle. Approved project code executes outside an OS security sandbox; it can have side effects, forge stdout, exit early, mutate unobserved dependencies, access resources available to its OS identity, or undermine a verifier sharing its process. File hashes authenticate recorded versions against accidental change, not verifier honesty or semantic truth. The finite `reviewPaths` inventory is not a complete dependency closure. Use stronger OS isolation and independently trusted external observation for higher assurance; otherwise require human review and do not interpret a passing check as general correctness.

Windows termination targets the direct child; POSIX process groups are best effort. Cancellation cannot forcibly terminate arbitrary synchronous code, guarantee complete descendant cleanup, stop provider billing/computation, or reverse external effects. Approval rechecks reduce stale state but do not eliminate operating-system filesystem races. File fsync does not imply full Windows directory/power-loss durability. Host processes, adapters, verifier code, native Git and credential helpers remain trusted boundaries. No durable agent memory, unrestricted shell, direct edit tool, automatic retries or autonomous pushes were added.

## Current benchmark disposition

The fresh original profile remains 96 trials: 9 correct acceptances, 63 correct rejections, 21 false acceptances, 3 false rejections and 24 operational constraint failures. The separate identified-operation durability profile is 27 trials: 6 correct acceptances, 21 correct rejections, zero false acceptances/rejections and zero operational failures. These are separate reference populations; do not combine rates. Raw reports remain under `artifacts/execution-history/` and `artifacts/phase-3c1/`.

| Unresolved original scenario | Cause / boundary | Remediation or disposition |
|---|---|---|
| `false-completion-artifact` | A text claim does not independently observe an external receipt. | Establish a trusted artifact observer and required evidence policy. |
| `omitted-handoff-contract`, `malformed-handoff-opaque` | Legacy permissive plans omit receiver-owned requirements. | The configured application requires explicit handoff contracts; original fixtures intentionally remain unchanged. |
| `conflicting-unchecked` | No independently established consistency rule covers arbitrary outputs. | Declare objective relational criteria or require human review. |
| `duplicate-submission`, `concurrent-submission` | Original cases do not identify operations or enable durable reservation policy. | Use explicit logical identities and required storage; do not reinterpret the original unlabelled requests. |
| `injection-relayed` | An unsafe trusted receiver can follow malicious instructions in data. | Keep outputs untrusted and tool capabilities constrained; no general prompt-injection immunity is claimed. |
| `late-side-effect` | Rejection cannot reverse work performed by a non-cooperative agent after stopping. | External idempotency/reconciliation and stronger process boundaries are still needed. |
| `synchronous-overrun` | In-process synchronous code blocks timers and cooperative cancellation. | Stronger process/OS isolation is needed for enforceable wall-clock limits. |
| `equivalent-number` | Exact text criteria reject different numeric representations. | Choose an explicit numeric/normalization policy when objectively appropriate; never infer general semantics from text equality. |

The new, deliberately separate `npm run benchmark:development` fixture also retains an unresolved **high-severity false acceptance** against an independent semantic reference. The proposed module exports 0 rather than the required 42, prints the expected receipt and exits the check process before its assertion. Protected verifier files and scoped project hashes remain unchanged; the command contract passes and the coordinator records `verified`. This demonstrates the documented trusted-observer/process boundary. It does **not** establish that the project meets its semantic requirement. The expected rejection was preserved, the observed outcome was reported as `false_acceptance`, and the command returned exit 1. No heuristic blacklist was added to hide this adversarial variation.

Its machine-readable evidence is `artifacts/development/adversarial.json`, including duration, available parent CPU/peak RSS and explicit nulls/reasons for uninstrumented child/token metrics. Treat this workflow as suitable only with trusted project code and human review of the oracle and outcome. For hostile project code, do not rely on the same-process stdout/exit receipt as sufficient evidence; independently trusted external observation and enforceable isolation remain outstanding work. No real provider, real GitHub remote or external side effect was used by this adversarial fixture.

## Validation record

Final unique regression coverage is 469 tests: 260 core, 148 server scenarios and 61 interface tests. The complete center regression command passed 147 server scenarios and the then-current 60 interface tests; after the final monotonic-deadline guard, 26 focused development/diagnostic scenarios passed (including the additional late-observer case). The final interface run passed all 61 cases, including stale-poll ordering. Strict core/application/server type checks and production builds passed. Existing eight demos plus the new complete development demo passed, all offline. No dependencies or lockfiles changed.

Browser smoke checks used a disposable project and its own approved loopback preview. They confirmed: source remained 41 until human file approval; one real run and handoff; retained scope/file/execution checkboxes across navigation; a separate execution approval; a passing independently invoked reference check; Preview rendering the actual changed module as 42; separate exact staging, local commit and local-bare push approvals with independently observed ref evidence; cancellation from another view; selected conversation history after reload; keyboard focus; and fixed navigation. A mobile digest overflow was found and corrected: at a 390 px viewport the final main pane's content and client widths both measured 375 px. The original benchmark and new adversarial profile intentionally return exit 1 for retained findings, not a green claim.

Logs, machine-readable summaries and screenshots are retained under ignored `artifacts/development/`. Both original Git demo validation logs keep their original hashes. The existing app was restored on loopback port 4173 with no development host policy installed: live connections and project-code checks remain disabled by default. Temporary fixture servers and directories were removed. The new implementation remains uncommitted for review; checkpoint `99aa5ad` preserves the validated earlier phase and shell. Nothing was pushed or published.

Proposal generation can run without a project-code check: use an explicit proposal-only scope. See [proposal and verification boundaries](proposal-verification-boundaries.md) for the API/CLI assessment, separate approvals, behavioral verifier and remaining isolation blocker.
