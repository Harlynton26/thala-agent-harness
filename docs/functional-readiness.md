# THALA functional readiness review

## Checkpoint and scope

Local checkpoint `2f37ff2` preserves the approved four-view Sea Glass/Obsidian interface, based on its passing strict builds, 73 interface tests, 132 responsive checks and preceding unchanged engine/server validation. The approved MIT notice remains Copyright (c) 2026 Lynda Speece. No cosmetic redesign is part of this readiness work. Remote remains Harlynton26/thala-agent-harness; nothing is pushed.

## Corrected verification finding

The prior high-severity development benchmark exported answer 0, printed FUNCTIONAL_OK and exited before the same-process check asserted answer 42. Exit 0 plus stdout matched the old contract, which incorrectly promoted the development run to verified. Agent review and protected checker bytes did not create an independent observation.

Completion now requires both the separately human-approved host command and one or more host-owned exact-file criteria. The built-in host observer reads approved workspace files through LocalAccess in the THALA process, outside the project child. Each criterion records its reference ID, path, expected and actual hashes, result and failure reason. The expected UTF-8 bytes come from host policy, never from the proposing/reviewing agent. Criteria and observed file versions are bound into the execution approval digest and rechecked before/after execution. There is no whitespace, newline or semantic normalization.

The version is host.observed.v2. Agent-generated JSON, success claims, process stdout and exit codes alone cannot pass. Missing/throwing observers, absent criteria, mismatched bytes, stale files, cancellation and deadline expiry cannot mark a run verified. A legacy command-only preset can produce diagnostic execution evidence but cannot complete development. Recovered historical process-only success remains preserved and is displayed as requiring reconciliation rather than silently being re-endorsed or rerun.

The isolated answer fixture declares `answer.mjs` must contain exactly `export const answer = 42;\n`, independently of the agent's proposal. The original attack is still executed and its original rejection reference is unchanged. The updated outcome is correct rejection despite the forged successful process receipt. This establishes this explicit file contract, not general runtime semantics or equivalence of arbitrary source programs. Semantically equivalent alternative source formatting can be rejected by this deliberately exact policy; choose an appropriate independently reviewed oracle before a real project.

Example host check extension (illustrative independent reference; do not copy it as a WaveLab requirement):

```json
{
  "id": "answer", "name": "Approved answer fixture",
  "executable": "C:/Program Files/nodejs/node.exe",
  "args": ["check.cjs"], "reviewPaths": ["check.cjs"],
  "timeoutMs": 2000, "expectedStdout": "FUNCTIONAL_OK\n",
  "acceptance": [{"id":"answer-source","path":"answer.mjs","expected":"export const answer = 42;\n","referenceId":"host/answer-source-42/v1"}]
}
```

Host catalog limits remain bounded; at most eight criteria per check, at most 64 KiB of expected bytes per criterion. Workspace sensitive-file, traversal and link policies still apply. Protected checker entrypoints remain immutable within a prepared development scope. Replacing the oracle requires a new host review/policy and scope; agent-authored tests are not independent merely because the host executes them.

## Bounded Git inspection

The old review duplicated full source and diffs for every changed file into one response and then rejected the entire response above 524288 bytes. The corrected capture accounts for whole serialized file records within a 196608-byte content budget and for the existing 65536-byte staged-diff budget. It omits a whole record rather than truncating it. Omitted counts are visible, and every omitted staged path contributes to blockedStaged. Only displayed complete files may be staged. A commit still requires all actual staged paths to be fully reviewed; independent staged-path enumeration still detects hidden gitlinks. Index/config/status/remote/identity fingerprints and fresh approval rechecks remain intact. Over-budget supported file versions and identities still contribute to the fingerprint, so changing an omitted file invalidates an outstanding approval without exposing its contents.

Catalog/command/index/deadline bounds are not increased or disabled. Oversized catalogs still fail closed with a bounded-review diagnostic. This is bounded batch review, not pagination or unlimited repository support: omitted files may need separate local review and a smaller change set. Hooks, filters, rewrites, signing programs, credential logging and unsupported linked repositories remain restricted. No global Git configuration is changed.

## Scoped Codex connection readiness

Installed metadata-only inspection found codex-cli 0.179.0; `exec --help` includes read-only sandbox, JSONL, ephemeral execution, model, working-directory and stdin options. No login, auth-file read or model request was performed. The restricted metadata invocation printed temporary alias permission warnings, but version/help succeeded.

Official sources reviewed: [CLI reference](https://learn.chatgpt.com/docs/cli/reference) and [approvals and security](https://learn.chatgpt.com/docs/agent-approvals-security). The documented read-only sandbox is a filesystem/command boundary, not a guarantee that project commands never run. Tool/plugin/configuration and provider authentication are distinct controls. A noninteractive adapter cannot safely pretend it has obtained a human permission that the CLI does not expose to THALA.

**There is currently no supported configuration-only step that enables live Codex inside the development coordinator.** development-host.json deliberately rejects codex-cli; the rejection and regression test remain. Do not rename its provider, use a custom factory to disguise it, bypass approvals, grant writes or inherit arbitrary commands to force it through.

Required sequence before a live Codex development run:

1. Owner explicitly approves the exact disposable project, transmitted file set, installed executable, account/model, maximum adapter requests, deadlines and cancellation policy. Earlier single smoke-test authorization is not reusable permission.
2. Establish and test a supported no-project-execution boundary for the installed CLI and its effective host/user/project configuration, tools, MCP and plugins. Otherwise use a separately reviewed isolated environment and obtain explicit approval for any permitted project execution. This engineering/security gate is unresolved; no speculative flag combination is supplied as an enforcement guarantee.
3. Implement/review a host-owned development connection binding that meets that boundary, preserves read-only CLI operation, structured arguments, bounded streams, independent criteria, request cap, deadlines and cancellation. Offline fixtures must prove that disallowed commands/paths and missing permissions are rejected. Current host loader remains deny-by-default until then.
4. Check authentication outside THALA with the provider's existing supported login mechanism. Never copy auth files, tokens or CLI credentials into agent JSON. CLI authentication does not authenticate the API adapter.
5. Configure named agents and explicit sequential proposal/review tasks; review frozen instructions, source hashes, handoffs, criteria and limits. Prepare configured development and separately approve live transmission. Agent output remains a structured proposal only.
6. Review exact file changes and approve application. Separately approve the exact host check and independently established acceptance criteria. Start the approved localhost server separately, connect only its approved origin, then review staging and local commit. Any push needs a new destination/branch/commit approval.

The reusable standalone CodexCliAdapter already requires allowProviderCalls:true, an approved working directory, explicit executable and supported-version metadata. It submits exec --sandbox read-only --json --ephemeral --color never --cd <approved-directory> with prompt data on stdin. That standalone opt-in is not a development-host connection or a no-command-execution guarantee. No live call was made here. The existing text-only API route remains a separate option, requiring its own explicit owner authorization and environment credential; it was not enabled or called.

## Validation and reproducibility

Final unique regression coverage: **489 passed** (260 core, 155 server with native Git and no skips, 74 UI). Strict checks and the production build passed. After the final omitted-file fingerprint update, three focused Git scenarios also passed: exact staging/commit/push, stale repository state, and aggregate-budget/omitted-file changes. No assertion, timeout or safeguard was relaxed. Logs and JSON live in artifacts/readiness/. Preserve earlier benchmark files and the two historical Git demo logs; baseline-hashes.json records their available hashes. Reproduction commands use only local fixtures:

```powershell
npm run center:build
node --test --test-concurrency=1 dist/test/*.test.js
$env:THALA_TEST_GIT = (Get-Command git).Source
node --test --test-concurrency=1 command-center/server-dist/*.test.js
npm --prefix command-center test
node command-center/server-dist/fixtures/development-demo.js
node command-center/server-dist/fixtures/development-adversarial.js
```

The UI test portion can also be run with `npm exec -- vitest run` from command-center. Keep timing-sensitive suites isolated from other CPU-heavy validation. No assertion or deadline is relaxed to obtain a pass. The development demo's approvals are simulated humans in its disposable project and local bare remote, not permission to mutate or push a real project. The browser fixture exposes only its isolated loopback preview.

### Complete offline walkthrough and retained failures

The isolated programmatic development demo passed, including separate exact staging, local commit and bare-fixture push approvals. The browser configured Developer/Reviewer agents through Settings, assigned develop/review with an explicit handoff, and used a configured offline workflow. A first predefined scope was cancelled before any application; its proposal remained unapproved. The configured scope ran once, exchanged two actual agent messages and one handoff, and left answer.mjs at 41 until human file approval. It then applied 42, required a separate exact command/criteria approval, and passed host.observed.v2 in 0.27s. The approved iframe rendered Answer: 42. Reload recovered the same receipt and history.

The browser also rejected an incorrect nonempty response, cancelled at the pre-dispatch human boundary from Settings, and recovered run history. Recorded failure results show the final task skipped; the cancelled run has one agent response and zero handoffs. Browser Git actions separately staged, locally committed and pushed to the disposable bare fixture. The independently read bare ref was d03eaaa234894cd28a25aa3e9b64a915d1137947, matching the exact reviewed commit. No actual GitHub remote was contacted. The normal THALA repository was inspected read-only: available, nine displayed files, seven omitted, a 191964-byte bounded response and local actions disabled by policy.

Durable records and screenshots are in browser-audit.json and the evidence gallery. Process interruption, ambiguous reservation recovery, missing/corrupt history, stale approvals, cancellation during verification, storage failures and duplicate prevention passed automated native-process tests. Browser reload verifies client recovery; those native tests separately verify server/process interruption.

Two failed validation logs are retained. server-final.txt initially passed 154/155; the new synthetic legacy-history fixture mistakenly assumed UUID filename order was revision order. Selecting the maximum revision fixed that fixture; production integrity assertions remain intact and the complete 155-test rerun passed. The first concurrent development demo stopped at the functional gate without a detailed settlement receipt; its exact cause cannot be established from that log. It was not treated as a pass. Diagnostics were improved, and the unchanged-deadline isolated demo and complete browser walkthrough subsequently passed. Node emits experimental localStorage warnings; the 74 UI tests and browser persistence checks passed.

The original forged-receipt baseline hash remains 88406c638adac9fd0f9517defc44d4d9a89ce01a5a3ede7ccf6cf851f5f52e50. Its rejection reference is unchanged. That separate one-negative-trial profile changed from false acceptance to correct rejection (1/1 to 0/1 false acceptances); do not pool it with other profiles or infer general success rates. All available baseline hashes and both historical Git demo log hashes were checked unchanged.

## Finding disposition

| Finding | Disposition | Remaining limit |
| --- | --- | --- |
| Forged stdout/exit completes the answer workflow | Corrected by required independently observed exact-file criteria | Does not establish arbitrary semantics; host observer remains trusted |
| Aggregate Git review rejects every file | Corrected for bounded batches; whole-file omission is explicit and staged omissions block commits | Very large catalogs, individual files/diffs and deadlines still fail closed |
| Interrupted or historical ambiguous execution | Reconciliation required, no automatic replay | External effects cannot be rolled back or guaranteed exactly once |
| Live Codex development connection | Blocked, existing deny preserved | No validated no-project-execution connection boundary |
| Hostile project process isolation | Unresolved | Same OS identity and best-effort termination are insufficient isolation |

## Remaining boundaries and WaveLab assessment

Trusted host policy, built-in observer code, the THALA process and durable history remain trusted. Arbitrary dishonest observer code is not made honest by hashing. Project code still runs under the host OS identity and can have side effects outside observed files. This correction is not an OS sandbox: a hostile process with access to the host can undermine files/processes or the observer. The finite reviewed file set is not a dependency closure. No exactly-once external execution or rollback is claimed.

Windows termination targets the direct child; POSIX process groups are best effort. Late descendants, synchronous blocking, provider billing/computation and external effects cannot be fully cancelled or reversed. Interrupted or ambiguous reservations require reconciliation; no automatic retries occur. Filesystem race and Windows power-loss durability limitations remain.

Original benchmark populations remain separate and unchanged: 96 original trials retain 21 false acceptances, three false rejections and 24 operational failures; the separate 27-trial identified-operation durability profile does not erase them. The new forged-receipt correction is reported separately against its unchanged rejection reference. Do not claim a clean global benchmark or superiority.

The intended WaveLab demonstration can proceed first as an offline controlled walkthrough on a disposable copy. A real live Codex-driven WaveLab project is blocked on the supported connection boundary above and on owner-approved project-specific independent acceptance criteria and execution/preview policies. Do not interpret the successful answer fixture as coverage of WaveLab's functionality. No real WaveLab files, live providers or real GitHub remotes were touched.
