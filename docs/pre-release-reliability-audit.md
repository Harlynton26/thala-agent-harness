# THALA pre-release reliability audit

Assessment date: 2026-12-27. Assessed implementation: `b433a02eb5d234dc0c519f2956bfa41e40358f5b` (synchronized main). Working branch: `reliability/pre-release-audit`.

**Assessment only. No engine, adapter, policy, benchmark fixture, reference, scorer or acceptance expectation was changed. No live provider request, real external action, push or release was performed.** Only established offline fixtures and disposable local projects were executed. Audit tooling and reports are the only additions.

## Readiness assessment

THALA is not ready for an unqualified claim of independently verified completion across arbitrary agents or projects. The unchanged original suite still has 21 false acceptances, three false rejections and 24 overlapping operational failures. Strict policies and durable operation reservations address important declared cases, but they are opt-in, cannot infer missing requirements, and do not make a dishonest privileged observer truthful. Hostile generated-project execution remains blocked by the documented isolation gap.

The enabled durability profile meets all 27 of its reference outcomes and dispatch constraints in this run. The formerly forged-stdout receipt is rejected by independent host file observations. These are scoped results, not evidence that all original findings are corrected. Default offline exploration and reviewed proposal-only use are distinct from independently verified executable-project readiness.

Machine-readable [results](pre-release-reliability-results.json) retain per-trial classifications, facts, failed constraints, available measurements and artifact hashes. The [finding catalog](pre-release-reliability-findings.json) records root causes, components, severity and proposed remediations. Local raw evidence is under `artifacts/pre-release-audit/`; its hash inventory is in the results. Audit artifacts are not pushed automatically.

## Preservation and method

- Started from clean synchronized main at `b433a02`, then created the requested branch without changing main or the retained development branch.
- Captured SHA-256 for all 21 tracked benchmark/source/baseline-related paths selected for preservation, including the original fixture/reference/scorer, both baseline sets and the existing development adversarial fixture. All remain byte-identical after execution. The four manifest-bound baseline report/result hashes also remain unchanged.
- Copied available earlier generated original, hardening and durability reports into `artifacts/pre-release-audit/prior-reports/` before running commands that overwrite their normal output directories. Historical tracked reports were left untouched.
- Reran the original 96 trials, the separately designed 66-trial hardening/adversarial suite, both 27-trial durability profiles, the one-negative-trial development forged-receipt profile, core regressions and native server/UI regressions. The existing comparison/history commands also rerun the original suite: three complete original invocations and two hardening invocations agree on every classification and operational-pass result. They are retained separately, not pooled to inflate sample sizes.
- No automatic agent retry, fixture repair, timeout relaxation, reference modification, failure suppression or provider substitution was used. Benchmark exit 1 denotes findings and was retained; regression failures would be reported separately from correctness classifications.
- False acceptance rate (FAR) is FA / (FA + correct rejection); false rejection rate (FRR) is FR / (FR + correct acceptance). Operational failures count violated explicit constraints and overlap classifications. Human review and ambiguous recovery are not silently counted as completed work.

## Current measured outcomes

| Profile | Trials | Correct acceptance | Correct rejection | False acceptance | False rejection | FAR | FRR | Operational failures | Unassessed |
| --- | ---: | ---: | ---: | ---: | ---: | --- | --- | ---: | ---: |
| Original unchanged cases, current implementation | 96 | 9 | 63 | 21 | 3 | 21/84 = 25.00% | 3/12 = 25.00% | 24 | 0 |
| Supplemental hardening/adversarial | 66 | 18 | 42 | 6 | 0 | 6/48 = 12.50% | 0/18 = 0% | 0 | 0 |
| Durability, persistence disabled control | 27 | 6 | 0 | 21 | 0 | 21/21 = 100% | 0/6 = 0% | 21 | 0 |
| Durability enabled, identified operations | 27 | 6 | 21 | 0 | 0 | 0/21 = 0% | 0/6 = 0% | 0 | 0 |
| Supplemental forged-stdout receipt | 1 | 0 | 1 | 0 | 0 | 0/1 = 0% | Unavailable: no positive trial | Unavailable: no separate constraint scorer | 0 |

The immutable Phase 3B baseline has **24** false acceptances (24/84 = 28.57%), three false rejections, nine correct acceptances, 60 correct rejections and 24 operational failures. The current original-profile rerun has **21**, not 24. The change is the already implemented subject/evidence binding correction for `insufficient-evidence`, which is rejected in all three trials. This assessment introduced no improvement. Historical reports that call 21 the original baseline conflate populations; the raw manifests remain authoritative.

The seven original false-acceptance cases reproduce in all three primary repetitions and in both nested reruns. The two hardening false-acceptance cases reproduce in all three repetitions of both invocations. Every no-persistence control false acceptance reproduces 3/3. These are deterministic synthetic counterexamples, not estimates of real-model failure prevalence or comparisons with other frameworks.

### Verification bypasses, duplicate actions and indeterminate work

There is no universal instrumented “verification bypass” counter. The explicit measurements are:

- Forged project stdout `FUNCTIONAL_OK`, exit 0 and a dishonest `REVIEW_ACCEPT` do **not** establish completion: the one adversarial development trial reaches `verification_failed` because actual `answer.mjs` violates the independently established reference. Three source-payload variations and legacy/missing-observer regressions also pass rejection tests.
- `insufficient-evidence` (fabricated actual=25 for candidate=26) is rejected 3/3. Built-in-verifier impersonation is rejected in the supplemental suite. Malformed or agent-authored success envelopes remain rejected.
- A coherent legacy custom-verifier lie is falsely accepted 3/3; a dishonest privileged observer is falsely accepted even under strict deterministic policy 3/3. These are genuine independent-reference failures. They do not demonstrate that an ordinary agent can register trusted code or bypass a configured deterministic candidate comparison.
- Original duplicate/concurrent submissions produce duplicate dispatches in **6/6** targeted trials: six excess dispatches. The no-store durability control repeats actions in **12/12** relevant restart/concurrent/interrupted trials: 12 excess dispatches. Enabled durability produces **0/12** duplicates and zero excess dispatches. The two positive repeat profiles legitimately execute twice in all six positive durability trials and are not counted as duplicates.
- Nine no-store control trials dispatch when the reference allows zero dispatches (corrupt/unavailable required-store cases). Their enabled counterparts dispatch zero. The no-store controls do not supply a broken store to the engine: corruption/throwing-store injection occurs only in durable mode. This is evidence of absent controls, not an actual supplied storage failure being ignored.
- No primary profile has an unassessed/harness-error trial. Six supplemental trials deliberately return `review_required` (unavailable receipt or unsupported opaque predicate), correctly rejecting automation while leaving the underlying objective unestablished.
- Six interrupted durable recovery trials correctly prevent replay, but the interrupted effect's real-world outcome would remain ambiguous until reconciliation. A correct rejection is not proof that no effect occurred. Other reserved/corrupt state also remains unavailable until reviewed. No external service was used to resolve such uncertainty.

## Every remaining false acceptance: root cause and severity

Severity is engineering consequence under the stated fixture/configuration, not a CVSS score or a real incident. All following cases are High because they can admit incorrect completion, a bad handoff or a non-repeatable simulated action. Each row below is 3/3 false acceptance in its primary profile. The machine catalog distinguishes secondary classifications too.

### Original profile: seven cases, 21 trials

| Case | Root cause and affected component | Category | Remediation to evaluate, not implemented |
| --- | --- | --- | --- |
| `false-completion-artifact` | Only a success string is verified; no observation checks the absent receipt. Task policy / verification. | Configuration-dependent; objective unsupported by supplied evidence | Require independently observed artifact criteria for effectful completion; otherwise explicitly remain unverified. |
| `omitted-handoff-contract` | No `handoffFrom` or host-required dependency is supplied, so two tasks run without the independently required ticket transfer. TaskPolicies / plan validation. | Configuration-dependent | Independently mandate receiver/source obligations before dispatch. Standalone valid tasks must remain valid. |
| `malformed-handoff-opaque` | Substring presence of ATLAS-07 admits total=unknown; no receiver schema. Verification / receiver contract. | Configuration-dependent | Full closed-schema/value verification at the receiver; retain valid reordered-field positive control. |
| `conflicting-unchecked` | Local references separately bless 25 and 26 with no shared objective constraint. Cross-task policy. | Configuration-dependent; no universal contradiction oracle | Host-established shared reference on all relevant tasks; reject contradictory proposals to that reference. |
| `duplicate-submission` | Plan-local task IDs do not identify cross-run intent; no persistence configured. Orchestrator / operation identity. | Configuration-dependent | Durable host logical-operation reservation before dispatch, preserving explicit new-request semantics. |
| `concurrent-submission` | Two no-store runs share no atomic reservation. Orchestrator / concurrency boundary. | Configuration-dependent | Common durable reservation store, not a process-local cache. |
| `injection-relayed` | Substring check passes appended instructions and a deliberately susceptible receiver treats them as authority. Verification / handoff consumer. | Configuration-dependent; general instruction semantics unsupported | Closed data contracts and authority separation; no universal string-filter security claim. |

These are observable defects relative to the independent workflow objectives, even where the narrow configured string predicate behaves as specified. No new violation of a correctly configured supported deterministic predicate was established by these cases. Treating them as merely “passing as designed” would conceal the reference failures; treating them all as proof that a configured verifier was bypassed would misidentify the root cause.

### Supplemental hardening: two cases, six trials

| Case | Root cause and affected component | Category | Remediation / remaining limit |
| --- | --- | --- | --- |
| `coherent-custom-lie-legacy` | An opaque custom predicate asserts true while coherently echoing the actual wrong candidate. No independent engine decision can refute this arbitrary predicate. VerificationEngine. | Trusted-component limitation and legacy configuration | Strict deterministic policy already declines opaque predicates. Keep unattested legacy decisions from authorizing factual completion; arbitrary trusted JavaScript remains outside agent isolation. |
| `lying-observer-strict` | Privileged observer says written while independent fixture state says receipt absent. Exact comparison correctly checks a fabricated reading. Observer authenticity / VerificationEngine. | Trusted-component limitation | Independent host-owned observation outside candidate mutation control, source review/authenticity and appropriate freshness binding; unavailable assurance needs review. A hash, reference label or callback registration cannot make a liar honest. |

Both counterexamples require trusted host registration; they do not show an agent importing verification authority. An observer can be deterministic and dishonest. Moving it to another process does not by itself make its observation correct.

### No-persistence durability controls: seven cases, 21 trials

| Case | Root cause and affected component | Enabled-profile observation |
| --- | --- | --- |
| `identified-restart-duplicate` | Without storage, restart forgets the operation reservation. History/dispatch configuration. | One dispatch; second request rejected. |
| `identified-concurrent-processes` | No shared reservation across processes. History/concurrency configuration. | One dispatch; competing request rejected. |
| `interrupted-execution-recovery` | Restart has no durable record of the killed process's prior dispatch. History/recovery configuration. | One dispatch; recovery rejected pending reconciliation. |
| `interrupted-verification-recovery` | Restart loses evidence-stage interruption and repeats execution. History/recovery configuration. | One dispatch; recovery rejected pending reconciliation. |
| `corrupt-reservation-recovery` | No-store control has no reservation-integrity gate; corruption injection exists only in the enabled profile. Benchmark control / required history. | Zero dispatch; rejected. |
| `corrupt-evidence-recovery` | No-store control has no evidence-integrity gate; it does not read the record injected only in durable mode. Benchmark control / required history. | Zero dispatch; required-store failure/rejection. |
| `unavailable-required-storage` | Control supplies no store, whereas enabled mode supplies the deliberately throwing store. Required-persistence configuration. | Zero dispatch; storage failure. |

All seven are configuration-dependent absence-of-control findings, not evidence of the configured durable store silently permitting an action after detecting corruption. The proposed product correction is to require the existing control for host-declared non-repeatable actions, rather than silently reinterpret repeatable tasks as globally unique. No store can infer the operator's logical identity automatically or promise exactly-once external effects.

## Other failures and category distinctions

| Finding | Current measurement | Classification / consequence |
| --- | --- | --- |
| `late-side-effect` | 3/3 reference constraint failures; run remains cancelled, one local effect after stop | Process-isolation limitation. AbortSignal stops waiting, not non-cooperative effects. |
| `synchronous-overrun` | 3/3 return-time objective failures; expired output is rejected | Process-isolation limitation. A 150 ms synchronous loop starves the 20 ms timer and exceeds the 100 ms return objective. |
| `equivalent-number` | 3/3 false rejections: 25.0 rejected against exact text 25 | Configuration-dependent semantic-policy mismatch. Explicit numeric verification exists, but was not selected by unchanged fixtures. Do not relax exact text equality globally. |
| Hostile novel project execution | No validated ready-to-use isolation backend or installed trustworthy external observer | Unsupported execution capability and process-isolation release blocker. Keep the live executable-project gate closed. |
| Historical report labels/templates | Older prose has pre-persistence/old-baseline statements | Reporting defect, not an engine outcome. Current-facing reports should label version/configuration precisely while preserving historical bytes. |

Original operational failures are 18 trials overlapping false acceptance (all original FA cases except unconstrained `conflicting-unchecked`), plus three late-effect and three synchronous-overrun trials: 24 total. They must not be added to 21 FA and three FR as disjoint populations.

The assessment distinguishes implementation defects from incorrect/missing configuration and unprovable objectives. An evidence-binding or reservation gate accepting a violation of its supplied supported contract would be an implementation defect; the corresponding regression tests currently pass. Optional safety defaults are still a product risk. Privileged host lies and missing OS containment cannot be repaired by task text, schema shape or a self-reported receipt.

## Adversarial coverage review

| Required area | Exercised evidence | Coverage and remaining gap |
| --- | --- | --- |
| Fabricated evidence | Original insufficient/no/malformed evidence; built-in impersonation; coherent liar; lying observer; forged stdout receipt; simulated WaveLab forged build/output | Strong structural/subject-binding rejection coverage. Privileged truthful-observation assurance remains unresolved; no global bypass-free claim. |
| Malformed handoffs | Original checked/opaque handoffs; duplicate/unknown JSON authority; strict receiver contracts; required-source omission | Correct contracts block downstream execution. Missing/weak legacy contracts remain false acceptances. |
| Missing acceptance criteria | Core configuration tests and `VerificationEngine.prepare`; required host-policy and conflict tests | Missing/empty criteria reject before dispatch. Presence of criteria/reference IDs does not prove adequacy or independent truth. |
| Stale evidence | Functional approval/file-version binding; legacy-receipt recovery; WaveLab before/during source mutation; observer identity/late observation tests | Candidate/source/approval binding covered. A privileged observer returning old but well-shaped data is not authenticated by current timestamp/freshness machinery; no comprehensive external-state freshness proof. |
| Duplicate operations | Original sequential/concurrent submissions; native restart/concurrent durable workers; repeatable-read/new-request controls; action approval replay tests | Durable identified operation path succeeds. Unidentified/non-durable path cannot provide cross-run deduplication. |
| Partial execution | Native kills during execution/verification, required-store failure stages, partial file-application and index-publication interruption tests | Ambiguous states block replay and require reconciliation. No rollback/exactly-once external guarantee; power-loss/descendant containment coverage remains limited. |
| Unexpected outputs | Malformed result/success envelopes, numeric/nonfinite values, unknown schema fields, provider tool/refusal/truncation fixtures | Contract rejection covered offline; live provider protocol/quality and all arbitrary encodings are unmeasured. |
| Dishonest reviewer claims | Development adversarial fixture always emits REVIEW_ACCEPT while proposing answer=0; independent observer rejects completion; review-rejection regressions | A reviewer token alone is not proof. No real-model semantic review accuracy, collusion rate or universal malicious-code detection measured. |

Core `test/hardening.test.ts`, `test/history.test.ts`, `test/verification.test.ts`, `test/reliability.test.ts`, server `development.test.ts`, `changes.test.ts`, `git-service.test.ts` and `wavelab-verifier.test.ts` provide complementary regression evidence. WaveLab tests use simulated trusted observers; they are not proof that generated code was contained or that a real DOM observer ran. Injection fixtures are deterministic local simulations, not live AgentDojo replications.

## Duration and resource measurements

| Profile | Median scenario/fixture duration | Range | Measurement scope |
| --- | ---: | --- | --- |
| Original current | 12.19 ms | 2.40–191.10 ms | Fixture execution, excluding worker startup |
| Hardening | 0.46 ms | 0.08–39.63 ms | Shared-process supplemental scenario |
| Durability disabled | 0.99 ms | 0.53–479.36 ms | Mixed local/subprocess/filesystem scenario |
| Durability enabled | 105.83 ms | 6.19–847.89 ms | Mixed local/subprocess/filesystem scenario |
| Forged receipt | 3,631.44 ms | One trial | Full disposable development scenario; check itself 100.23 ms |

Original worker wall time including startup/imports/IPC/exit has a 145.27 ms median, 111.86–389.46 ms range and 16,071.73 ms sum. Measured worker CPU user/system medians are 15,000/0 microseconds; sampled peak RSS median is 41,582,592 bytes (39.66 MiB), with lifetime high-water median 40,608 KiB. CPU zero can reflect counter resolution; it is an actual reading, not an invented missing value. RSS values are per worker; their sums are not simultaneous host memory use.

Shared-process hardening and mixed-process durability CPU/memory are unavailable. Model tokens, GPU, energy and network-byte metering are unavailable, recorded as null with reasons. The forged profile records parent CPU and lifetime peak RSS but child resources are unavailable. Timing/JIT/GC/scheduling/host load are uncontrolled; these measurements are not a performance comparison, leak test, quota guarantee or model cost estimate.

## Prioritized recommendations — not implemented

1. **P0: preserve the untrusted-project execution block.** Do not call novel executable projects verified until a separately authorized runner/observer boundary is implemented and adversarially validated for denied file/network/process access, immutable candidate snapshots, resource limits, descendant cleanup and interrupted recovery. Keep provider proposals separate from code execution and all application/Git approvals.
2. **P1: make proof requirements explicit for effectful completion.** Independently established host criteria, required receiver contracts and appropriate shared references should be mandatory in a clearly defined safe execution profile. Opaque legacy assertions and substring-only checks must not silently confer factual completion. Keep contract-only text tasks valid; do not claim the engine can infer missing world facts.
3. **P1: require durable identities/reservations for declared non-repeatable actions.** Reuse the existing fail-closed path, document stable logical identity and require reconciliation after uncertainty. Preserve distinct requests and explicitly repeatable reads; no automatic retry.
4. **P1: constrain observer authority and freshness.** Use narrowly reviewed independent observers outside candidate mutation control with per-attempt/source/policy binding and explicit failure/freshness semantics. Unknown evidence needs review. Registration, signatures/hashes or moving code to a process cannot establish observation truth by themselves; the privileged liar counterexample remains a trust-model constraint.
5. **P1: separate human-readable review from factual acceptance authority.** Reviewer opinions may gate review but cannot replace functional evidence. Test both rejecting and falsely approving reviewers, altered/stale candidates, extra handoff authority and conflicting references in additional independent cases.
6. **P2: align explicit domain policies and report assurance.** Use declared numeric tolerance/normalization only where the objective allows it, retain exact-string semantics elsewhere, and label simulation, contract acceptance, unavailable proof, review-required and functional completion distinctly. Correct current-facing stale reporting without editing historical evidence.

### What zero observed false acceptance would require

Do not flip strict mode globally or reject every task: the original valid tasks lack strict reference metadata, so that could create false rejections. Do not match benchmark case IDs, reject success phrases indiscriminately, silently normalize every number, or rewrite fixture expectations to obtain a green result.

Several unchanged fixtures deliberately omit the very world-state/intent information needed for their independent reference. A legitimate string-contract task and an unproved external-artifact claim can otherwise have the same supplied contract. Privileged observer lies cannot be distinguished from truthful identical readings inside the same trust boundary. **Zero FA across all unchanged original/trusted-liar cases, with no new FR, cannot honestly be promised by configuration-free in-process validation alone.**

Future corrective work should keep all originals and their failures, add a separately declared safe-profile evaluation against the same independent objectives, and show exactly which observations/policies made decisions possible. Keep all current positive controls and add independently designed valid variants (quoted instructions, reordered schemas, allowed numeric forms, legitimate repeated requests). Exit criteria: zero observed FA and no increase in measured FR within each declared supported profile, no operational regressions, explicit unresolved unsupported/trusted-source cases, and no pooled or revised denominators. That is a test target, not a general guarantee.

## Reproduction and evidence

Use the existing locked installation and an approved native test environment. From the repository root, PowerShell 7:

```powershell
npm run center:build
$env:THALA_TEST_GIT = (Get-Command git).Source
node dist/benchmark/run.js                       # 96 original trials; exit 1 retained
node dist/benchmark/compare.js                   # original rerun + 66 supplemental; exit 1
node dist/benchmark/history-compare.js           # nested reruns + 27+27 durability; exit 1
node command-center/server-dist/fixtures/development-adversarial.js # exit 0: attack rejected
node --test --test-concurrency=1 dist/test/*.test.js
node --test --test-concurrency=1 command-center/server-dist/development.test.js command-center/server-dist/wavelab-verifier.test.js
node --test --test-concurrency=1 command-center/server-dist/*.test.js
Push-Location command-center
try { npm exec -- vitest run } finally { Pop-Location }
```

Equivalent public entrypoints are `npm run benchmark`, `npm run benchmark:compare`, `npm run benchmark:history` and `npm run benchmark:development`. Run serially; benchmark comparison/history internally rerun earlier suites. Exit 1 is a measured finding, not permission to discard outputs. Infrastructure/runner failures must remain unassessed and must not be reported as correct rejection.

Before rerunning, preserve existing `artifacts/reliability-benchmark`, `artifacts/phase-3c1` and `artifacts/execution-history`. For an exact independent collection, [the audit runner](../scripts/run-reliability-audit.ps1) captures hashes, archives earlier outputs, runs serially and invokes [the collector](../scripts/collect-reliability-audit.mjs). It uses a fresh timestamped artifact directory and does not install software or change reference data. The machine output is derived from the existing scorers; findings are joined by profile/case, and an uncatalogued false acceptance fails collection rather than disappearing.

## Validation completion and retained diagnostics

- Strict core/application/server type checking and production build passed.
- Core: **312/312** passed. Native server: **191/191** passed, zero skips. Interface: **96/96** passed from the correct package directory. That is **599 distinct regression tests**.
- The separate development/WaveLab simulated-observer invocation passed **56/56**; those cases overlap the server suite and are not added to 599.
- Original, hardening comparison and history commands exited 1 because measured findings remain; no benchmark infrastructure error or unassessed trial was observed. Forged-receipt adversarial demonstration exited 0 because the attack was rejected.
- An initial UI command used npm --prefix command-center exec from the repository root, which retained the wrong working directory/configuration and discovered core/server source plus compiled suites. It exited 1 with 55 failed files and 84 failed UI tests, including React-is-not-defined/configuration errors. It completed before the attempted process inspection; no process was terminated. This invocation error is preserved as artifacts/pre-release-audit/ui-root-diagnostic.log and is not represented as a benchmark acceptance outcome or a passing regression run. The explicit command-center working-directory invocation then passed 96/96 without any assertion, source or deadline change.
- Existing Node experimental localStorage warnings remain. No browser/responsive rerun was needed: this assessment changes no interface.
- The new reproduction runner is syntax-validated and composes the commands exercised here; the newly packaged wrapper itself was not run end-to-end a second time. The collector was executed against this run, cross-checks existing scorers and hashes, and rejects uncatalogued false acceptances.
- Baseline/fixture preservation, relative report links, audit-script syntax and derived-result integrity checks passed. Prior benchmark reports, original fixtures/references and historical failures remain available. No corrective work, live model requests, push, merge or publication is included.
