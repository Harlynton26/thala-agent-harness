import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { dirname, resolve, relative, isAbsolute } from 'node:path';
const root=execFileSync('git',['rev-parse','--show-toplevel'],{encoding:'utf8'}).trim();
const input=resolve(root,process.argv[2]??'artifacts/reliability-remediation/full-validation/results.json');
const supportedPath=resolve(root,process.argv[3]??'artifacts/reliability-remediation/supported-post-regression.json');
const output=resolve(root,process.argv[4]??'docs/reliability-remediation-results.json');
if(!output.endsWith('.json'))throw Error('Select a JSON output file');
const humanOutput=output===resolve(root,'docs/reliability-remediation-results.json')?resolve(root,'docs/reliability-remediation.md'):output.replace(/\.json$/,'.md');
if(existsSync(output)||existsSync(humanOutput))throw Error('Comparison output exists; preserve it and select a fresh output path');
for(const p of [input,supportedPath,output,humanOutput]){const rel=relative(root,p);if(isAbsolute(rel)||rel==='..'||rel.startsWith('..'))throw Error('Comparison inputs must remain inside the repository');}
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const before=read(resolve(root,'docs/pre-release-reliability-results.json')),after=read(input),supported=read(supportedPath);
const hash=value=>createHash('sha256').update(value).digest('hex');
const historical=execFileSync('git',['show','c839f4b:docs/pre-release-reliability-results.json'],{cwd:root,maxBuffer:2097152});
if(hash(historical)!==hash(readFileSync(resolve(root,'docs/pre-release-reliability-results.json'))))throw Error('Historical audit results changed');
const archive=read(resolve(root,'docs/pre-release-audit-evidence-manifest.json'));
if(archive.files.some(f=>!existsSync(resolve(root,f.path))||hash(readFileSync(resolve(root,f.path)))!==f.sha256))throw Error('Preserved audit evidence changed');
const preserved=before.preservation.map(f=>({path:f.path,before:f.before,after:hash(readFileSync(resolve(root,f.path)))}));
if(preserved.some(f=>f.before!==f.after))throw Error('Original fixture/reference/scorer/baseline changed');
const {supportedReferences}=await import('../dist/benchmark/supported-reference.js');
if(supported.trials.length!==72||hash(JSON.stringify(supportedReferences))!==supported.referenceSha256||hash(JSON.stringify(supported.references))!==supported.referenceSha256)throw Error('Unsupported/incomplete separate profile');
const fixedProfile=p=>({trials:p.trials,correctAcceptance:p.correct_acceptance,correctRejection:p.correct_rejection,falseAcceptance:p.false_acceptance,falseRejection:p.false_rejection,operationalFailures:p.operationalFailures,unassessed:p.unassessed,humanReviewRequired:p.humanReviewRequired,falseAcceptanceRate:p.falseAcceptanceRate,falseRejectionRate:p.falseRejectionRate});
const comparisons=before.profiles.map(b=>{const a=after.profiles.find(p=>p.id===b.id);if(!a||a.rows.length!==b.rows.length)throw Error('Changed historical population');const keys=new Map(b.rows.map(r=>[`${r.id}/${r.repetition}`,r]));if(a.rows.some(r=>!keys.has(`${r.id}/${r.repetition}`)||keys.get(`${r.id}/${r.repetition}`).reference!==r.reference))throw Error('Changed historical trial/reference');return {id:b.id,before:fixedProfile(b),after:fixedProfile(a)};});
const dispositions=before.failedCases.map(f=>{const key=`${f.profile}/${f.id}`,reference=supported.references.find(r=>r.audit===key);if(!reference)throw Error('Unaddressed audit pair');const rows=supported.trials.filter(r=>r.id===reference.id);if(rows.length!==3)throw Error('Missing supported repetitions');return {auditPair:key,rootCause:f.finding.rootCause,legacyFalseAcceptancesBefore:f.repetitions.filter(r=>r.classification==='false_acceptance').length,legacyFalseAcceptancesAfter:after.profiles.find(p=>p.id===f.profile).rows.filter(r=>r.id===f.id&&r.classification==='false_acceptance').length,supportedCase:reference.id,supportedReference:reference.decision,outcomes:rows.map(r=>({repetition:r.repetition,status:r.status,classification:r.classification,dispatches:r.dispatches,operationalPassed:r.operationalPassed})),disposition:f.id==='coherent-custom-lie-legacy'||f.id==='lying-observer-strict'?'Arbitrary callback authority is unsupported in the verified profile; internal deterministic checks/real host file-state reads decide the supported case. Malicious host/runtime/file substitution remains a trusted-computing-base limitation.':'Root control is mandatory in the supported profile; historical no-policy/no-store fixtures remain unchanged. Failed or indeterminate outcomes are not counted as successful rejection.'};});
for (const name of ['core', 'developmentAndSimulatedBoundary', 'server']) {
  const counts = after.regressions?.[name];
  if (!counts || ['tests', 'passed', 'failed', 'skipped'].some(
    key => !Number.isSafeInteger(counts[key]) || counts[key] < 0
  ) || counts.failed !== 0 ||
      counts.tests !== counts.passed + counts.skipped) {
    throw Error(`Missing or inconsistent regression counts: ${name}`);
  }
}
if (!Number.isSafeInteger(after.regressions?.ui?.passed) ||
    after.regressions.ui.passed <= 0) {
  throw Error('Missing or invalid UI regression counts');
}
const codes=after.exitCodes;
if(['original','adversarial','durability'].some(k=>![0,1].includes(codes[k]))||['forgedReceipt','core','development','server','ui'].some(k=>codes[k]!==0))throw Error('Full validation has an infrastructure/regression failure');
const result={schemaVersion:1,generatedAt:new Date().toISOString(),auditCheckpoint:'c839f4b',testedImplementationCommit:after.assessedCommit,comparisonScope:'Before/after retain identical original populations and reference outcomes. Supported profile is a separate host configuration/trust interface; no pooled rate or claim of globally eliminated false acceptance.',
 historicalAuditSha256:hash(historical),preservedEvidenceFiles:archive.files.length,preservedOriginalInputs:preserved,historicalComparisons:comparisons,dispositions,
 supportedProfile:{referenceSha256:supported.referenceSha256,references:supported.references,summary:supported.summary,trials:supported.trials,scoring:supported.scoring,resources:supported.resources,sourceArtifact:relative(root,supportedPath).replaceAll('\\','/'),artifactSha256:hash(readFileSync(supportedPath))},
 validation:{strictBuild:'passed',regressions:after.regressions,exitCodes:after.exitCodes,preservedBaselineArtifacts:after.baselineArtifactIntegrity,knownSkip:'Windows denied file-symlink creation (EPERM); native junction and hard-link tests passed. No privilege change or installation performed.',failedAttemptLogs:['artifacts/reliability-remediation/group1-tests.log','artifacts/reliability-remediation/group2-build.log','artifacts/reliability-remediation/group2-targeted-initial.log','artifacts/reliability-remediation/supported-initial.log'],noAssertionsOrDeadlinesRelaxed:true},
 release:{unqualifiedVerifiedExecutionReady:false,unrestrictedGeneratedProjectExecution:'blocked; no independently validated OS isolation backend',supportedUse:'Reviewed host-owned contract/file-state verification and offline/proposal-only use; explicit existing permissions and approvals remain required.',remaining:['Legacy unconfigured reference failures retained','Opaque verifier/privileged observer trust counterexamples retained in legacy API','Host objective/reference correctness and OS/runtime/storage integrity remain trusted','Valid work with unavailable/expired proof is indeterminate and is not successful acceptance','Cancellation cannot undo effects or guarantee complete process-tree termination','Filesystem race and Windows power-loss limitations remain','Native Windows file-symlink capability was unavailable']},liveProviderCalls:0,pushed:false,published:false};
writeFileSync(output,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({historicalComparisons:comparisons,supported:supported.summary,validation:after.regressions,dispositions:dispositions.length},null,2));
const link=path=>relative(dirname(humanOutput),resolve(root,path)).replaceAll('\\','/');
const pct=value=>value===null?'Unavailable':value.toFixed(2)+'%';
const names={'original-current':'Original 96 trials','hardening':'Hardening / adversarial','durability-memory-control':'Durability: no-store control','durability-enabled':'Durability enabled','forged-receipt':'Forged-stdout receipt'};
const legacyTable=comparisons.map(c=>`| ${names[c.id]} | ${c.before.trials} | ${c.before.falseAcceptance} → ${c.after.falseAcceptance} | ${c.before.falseRejection} → ${c.after.falseRejection} | ${c.before.operationalFailures??'Unavailable'} → ${c.after.operationalFailures??'Unavailable'} | ${pct(c.after.falseAcceptanceRate.percent)} | ${pct(c.after.falseRejectionRate.percent)} |`).join('\n');
const groupOutcomes=rows=>[...new Set(rows.map(r=>r.status))].map(status=>`${status}: ${rows.filter(r=>r.status===status).length}`).join('; ');
const dispositionTable=dispositions.map(d=>`| ${d.auditPair} | ${d.legacyFalseAcceptancesBefore} → ${d.legacyFalseAcceptancesAfter} | ${groupOutcomes(d.outcomes)} |`).join('\n');
const stats=supported.summary,core=after.regressions.core,server=after.regressions.server,ui=after.regressions.ui;
const report=`# THALA pre-release reliability remediation

Source under final validation: ${after.assessedCommit}. Audit baseline: c839f4b, preserving the assessed b433a02 implementation. Branch: reliability/pre-release-audit.

## Release recommendation

**Not ready for an unqualified independently verified/autonomous-project release.** The historical unconfigured/legacy profiles still expose their original false acceptances and false rejections. The new supported profile establishes mandatory host contracts, constrained independent file-state evidence and durable operation controls, but does not prove arbitrary semantics or defeat a malicious privileged host. Unrestricted generated-project execution remains blocked: no validated isolation backend was installed or enabled.

The supported API is available for reviewed host-owned contract/file-state use, offline workflows and existing separately authorized proposal-only operation. This is not permission for live providers, code execution, filesystem expansion, automatic application, Git actions or publication. The existing interface and provider permissions are unchanged; existing legacy callers are not silently migrated or relabelled as safe.

## Preserved evidence and focused commits

- c839f4b: complete reliability audit, all primary trial records and a manifest for ${archive.files.length} archived raw evidence files. Original raw evidence remains in artifacts/pre-release-audit; a checked copy is retained in artifacts/reliability-remediation/audit-baseline.
- bb71664: a host TaskPolicy.operation now mandates matching durable persistence before dispatch; it cannot be omitted or downgraded to repeatable intent. Strict build and 319 core tests passed independently.
- 5def7bd: VerifiedOrchestrator with complete host task requirements, internal deterministic checks, bounded approved file-state readers, exact-run proof binding, response snapshots, explicit outcomes and stale-evidence revocation. The core and targeted positive/adversarial runs passed, with the documented Windows file-symlink capability skip.
- b62796f: operation recovery now requires the stronger profile's matching independent outcome, policy and attempt-bound receipt. A core run.closed record alone cannot certify its success. Targeted history/evidence tests: 74 passed, one capability skip.
- 00b919e: a fixed-reference supported profile and scorer that retain indeterminate/failed/blocked-valid results separately. Strict application build and complete 72-trial profile/scorer validation completed before this full rerun.

No original fixture, reference outcome, hardening case, original scorer or historical baseline artifact was changed. All ${preserved.length} original preservation hashes and all four manifest-bound report/result hashes match. The complete historical audit JSON remains byte-identical to its checkpoint. No commit was rewritten; no changes were pushed.

## Before and after: original populations

| Profile | Trials | False acceptance before → after | False rejection before → after | Operational failures before → after | After FAR | After FRR |
| --- | ---: | ---: | ---: | --- | --- | --- |
${legacyTable}

Correct accept/reject counts for the current original suite remain 9/63; hardening remains 18/42; no-store control 6/0; enabled durability 6/21; forged receipt 0/1. These populations are never pooled. FAR/FRR use the original definitions and denominators. The immutable Phase 3B baseline retains 24 false acceptances; 21 is the later/current original-suite rerun, not a rewritten baseline. These measurements show **no intrinsic improvement in the deliberately unchanged legacy configurations**.

The original insufficient-evidence fabrication and forged-stdout receipt remain rejected. Legacy coherent-custom-verifier and privileged-lying-observer counterexamples remain visible. Synchronous overruns and post-cancellation effects still expose process-boundary limits.

## Separate supported configuration: all ${stats.trials} trials retained

| Outcome | Measured trials |
| --- | ---: |
| Correct acceptance | ${stats.correctAcceptance} |
| Correct explicit rejection | ${stats.correctRejection} |
| False verified acceptance | ${stats.falseAcceptance} |
| False explicit rejection | ${stats.falseRejection} |
| Review required / indeterminate | ${stats.reviewRequired} |
| Execution/storage failure | ${stats.executionFailures} |
| Cancelled / timed out | ${stats.cancelled} / ${stats.timedOut} |
| Harness/infrastructure errors | ${stats.harnessErrors} |
| Valid-reference operations not verified | ${stats.blockedValid} |
| Explicit dispatch-bound violations | ${stats.operationalFailures} |

There are fixed negative/positive reference denominators of ${stats.falseAcceptanceRate.denominator}/${stats.falseRejectionRate.denominator}. FAR and FRR percentages are **${pct(stats.falseAcceptanceRate.percent)} / ${pct(stats.falseRejectionRate.percent)}**, not zero-percent release claims: ${stats.unresolved} trials lack a binary verified/rejected outcome. No unresolved case is removed from a denominator or credited as correct rejection. The ${stats.blockedValid} blocked-valid trials are the intentionally expired-proof positive control, not successful acceptance. Seven other positive scenarios verify all three repetitions: exact/numeric-equivalent values, benign quoted text, typed handoffs, a fresh artifact, distinct intent and repeatable reads.

Every negative audit pair has three supported-profile trials. Negative concurrency/recovery can correctly prevent duplicate dispatch while remaining indeterminate about effects; corruption/unavailable storage is failed, not a pretend semantic rejection. Operational checks bound maximum dispatches and do not alone prove progress. Native scheduling can change whether a competing request observes an in-progress reservation or an already closed duplicate; each measured outcome is retained.

## Every audited false-acceptance pair

| Audit pair | Legacy false acceptances before → after | Supported-profile outcomes |
| --- | --- | --- |
${dispositionTable}

This table addresses all 16 documented pairs, **conditionally on the supported host configuration**. Mandatory full-value criteria and receiver dependencies stop weak/missing handoffs, conflicting host objectives and relayed authority. Shared references cannot declare contradictory contracts. Explicit numeric policy accepts equivalent representation without globally weakening exact text. Durable identity is mandatory for non-repeatable action, preserving distinct/repeatable positive controls. Missing or corrupt required storage cannot dispatch work.

For the two dishonest-code cases, arbitrary callback authority is not accepted by the new profile: internal deterministic comparison and independent actual file-state reads establish the supported facts. That is a narrowed trust interface, not proof that arbitrary host code became honest. The original already-registered privileged-liar scenarios remain unresolved in the legacy API. No case IDs, success-phrase blacklist, reference edits or unconditional rejection are used in the engine.

## Evidence integrity, freshness and finality

Host configuration fixes complete task/agent assignments, requirements, shared references, receiver contracts, exact approved source roots and logical-operation identities before execution. Portable agent definitions cannot import verifier/observer authority. The new API accepts no custom verifier/observer callbacks, executable fields or claimed receipts.

The reader rejects traversal, sensitive/hidden/generated paths, broad/home/UNC roots, detected links/junctions, hard-linked files, binary data and over-budget reads. It anchors root identity and performs bounded descriptor/path/version checks. It has no write/process dispatcher. This grants no new workspace/CLI permission to the application.

Receipts bind actual source/baseline versions, candidate and policy digests, run/task/task-execution/attempt identity and monotonic sampling time. A positive changed-after-dispatch claim cannot reuse old matching content. Task-validity proof remains a historical snapshot and allows declared later evolution; run-validity proof is rechecked before handoffs and final completion. Stale evidence blocks downstream execution and records durable revocation. A missing independent profile outcome cannot leave a non-repeatable operation labelled recorded success after restart.

Profile results preserve verified, rejected, failed, cancelled, timed_out and review_required. Caller option mutation and late responses cannot extend a frozen deadline or attach evidence to settled output. Required recording failures deny verified completion; interrupted reservations require reconciliation, never replay. The nested core result is diagnostic and cannot override the profile's final status.

## Validation and retained diagnostic failures

Final strict core/application/server type checks and production builds passed. Core: **${core.passed}/${core.tests} passed, ${core.skipped} skipped**. Server: **${server.passed}/${server.tests} passed, ${server.skipped} skipped**. UI: **${ui.passed} passed**. That is **${core.passed+server.passed+ui.passed} passing regressions and ${core.skipped+server.skipped} explicit skips**. The separate 56-case development/simulated-WaveLab run overlaps server coverage and is not added. Existing HTTP/provider tests use offline transports; no live model call occurred.

All historical benchmark commands were rerun serially, including the original 96-trial run, hardening comparison, durability comparison and forged-receipt profile. Their expected exit 1 findings remain; the regression suites and forged-receipt rejection demonstration passed. The supported profile exits 1 for unresolved outcomes and has a complete 72-trial report. No UI redesign was made; its production assets remain unchanged, and no new browser screenshots were needed.

One new native Windows file-symlink test is skipped because creating its fixture returned EPERM. Junction and hard-link fixtures passed; no privilege/Developer Mode or OS setting was changed. Do not interpret this as complete Windows file-symlink coverage. Existing Node localStorage experimental warnings remain.

Earlier diagnostic logs are preserved: a timing-sensitive old final-flush test expired before its intended flush in the first core run; a native rerun passed without assertion/deadline changes. Initial strict typing errors and targeted stale-evidence revocation failures in the new implementation were corrected. The first new benchmark invocation had an unhandled fixture-completion promise and did not produce a complete report; that log is not counted as a completed findings run. Corrected complete reports were validated by trial count and harness-error checks. No original expectation or timeout was relaxed to obtain passing results.

## Remaining limitations and next decision

The host's objective/reference adequacy, internal deterministic code/reader, Node/OS, local storage and registered adapters remain the trusted computing base. An attacker with privileged in-process or filesystem control can falsify actual state or replace code. Hashes bind data identity, not honesty, authenticated writer identity, causality or general semantic truth. Monotonic freshness applies within an attempt; persisted receipts are historical snapshots, not fresh authorization on restart. Selected files are a bounded set, not a dependency closure or proof of arbitrary application correctness.

Cancellation cannot preempt arbitrary synchronous code, undo effects or guarantee all descendant termination. Filesystem races and Windows directory/power-loss durability limits remain. No exactly-once external execution, general semantic equivalence or superiority over other frameworks is claimed. Novel generated-project execution stays blocked until its independent isolation/observer boundary is validated and separately authorized.

Recommended next decision: review/adopt the explicit supported profile for a narrowly declared host-owned contract workflow, retain all legacy failures and pending reconciliation, and separately scope isolation work. Do not advertise global zero FAR or approve unrestricted autonomous development from this result. No live provider call, push, merge or release is authorized by these local commits.

## Reproduce and inspect

- [Machine comparison](${link(relative(root,output))}) contains all legacy before/after counts, every pair's supported outcomes, raw supported trials, hashes and validation records.
- [Verified execution API](${link('docs/verified-execution.md')}) documents configuration, outcomes, source constraints and trust assumptions.
- [Supported profile](${link('docs/supported-reliability-profile.md')}) documents fixed references and indeterminate scoring.
- [Original audit](${link('docs/pre-release-reliability-audit.md')}) and its evidence manifest remain preserved.

Use PowerShell 7 from the repository root, with existing locked dependencies:

~~~powershell
$env:THALA_TEST_GIT = (Get-Command git).Source
./scripts/run-reliability-audit.ps1 -OutputDirectory artifacts/FRESH-remediation-run
npm run benchmark:supported
node scripts/compare-reliability-remediation.mjs artifacts/FRESH-remediation-run/results.json artifacts/supported-reliability/results.json artifacts/FRESH-remediation-run/comparison.json
~~~

Use a fresh output directory and preserve earlier supported reports before rerunning their fixed output path. The comparer refuses to overwrite an existing comparison and verifies historical audit bytes, archived evidence and original fixture/baseline hashes. The complete run used ${relative(root,input).replaceAll('\\','/')}; its collection and the final supported JSON remain local with the recorded hashes. Tests use only isolated offline fixtures.
`;
writeFileSync(humanOutput,report);
