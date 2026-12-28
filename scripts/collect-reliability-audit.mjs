import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve, relative, isAbsolute, join } from 'node:path';

// Assessment collector only: it neither runs agents nor changes reference outcomes.
const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const input = resolve(root, process.argv[2] ?? 'artifacts/pre-release-audit');
const output = resolve(root, process.argv[3] ?? 'docs/pre-release-reliability-results.json');
for (const target of [input, output]) {
  const rel = relative(root, target);
  if (rel === '..' || rel.startsWith('..') || isAbsolute(rel)) throw new Error('Assessment paths must remain inside this repository');
}
const read = path => JSON.parse(readFileSync(join(input, path), 'utf8'));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const preservation = read('preservation-before.json');
const preserved = Object.entries(preservation.files).map(([path, before]) => ({ path, before, after: sha256(readFileSync(join(root, path))) }));
if (preserved.some(row => row.before !== row.after)) throw new Error('A preserved fixture, baseline or scorer changed');
const original = read('original/results.json');
const adversarial = read('adversarial/comparison.json');
const durability = read('durability/comparison.json');
const forged = read('forged-receipt.json');
const exits = read('exit-codes.json');
const rate = (numerator, denominator) => ({ numerator, denominator, percent: denominator ? 100 * numerator / denominator : null });
const summarize = (id, rows, expected) => {
  const counts = Object.fromEntries(['correct_acceptance', 'correct_rejection', 'false_acceptance', 'false_rejection'].map(k => [k, rows.filter(row => row.classification === k).length]));
  const unassessed = rows.filter(row => row.classification === null || row.harnessError).length;
  const measured = { id, trials: rows.length, ...counts, operationalFailures: rows.some(row => typeof row.operationalPassed === 'boolean') ? rows.filter(row => row.operationalPassed === false).length : null,
    unassessed, humanReviewRequired: rows.filter(row => row.status === 'review_required').length,
    falseAcceptanceRate: rate(counts.false_acceptance, counts.false_acceptance + counts.correct_rejection),
    falseRejectionRate: rate(counts.false_rejection, counts.false_rejection + counts.correct_acceptance) };
  if (unassessed) { measured.falseAcceptanceRate.percent = null; measured.falseRejectionRate.percent = null; }
  if (expected && ['correct_acceptance', 'correct_rejection', 'false_acceptance', 'false_rejection'].some(k => measured[k] !== expected[k])) throw new Error(`Collector disagrees with existing scorer: ${id}`);
  return { ...measured, rows };
};
const originalRows = report => report.trials.map(t => ({ id: t.caseId, repetition: t.repetition, reference: report.references.find(r => r.id === t.caseId).decision, classification: t.evaluation?.classification ?? null,
  decision: t.observation?.decision ?? null, status: t.observation?.status ?? null, facts: t.observation?.facts ?? null,
  failedConstraints: t.evaluation?.checks.filter(c => !c.passed) ?? [], operationalPassed: t.evaluation ? t.evaluation.checks.every(c => c.passed) : null,
  durationMs: t.measurements.elapsedMs?.value ?? null, measurements: t.measurements, harnessError: t.harnessError }));
const hardeningRows = report => report.additionalTrials.map(t => ({ id: t.id, repetition: t.repetition, reference: t.reference, classification: t.classification, decision: t.outcome?.decision ?? null,
  status: t.outcome?.status ?? null, referenceFacts: t.outcome?.referenceFacts ?? null, operationalPassed: t.operationalPassed, durationMs: t.durationMs, harnessError: t.harnessError }));
const historyRows = mode => durability.trials.filter(t => t.mode === mode).map(t => ({ id: t.id, repetition: t.repetition, reference: t.reference.decision, classification: t.classification,
  decision: t.observation?.decision ?? null, status: t.observation?.statuses.join(',') ?? null, dispatches: t.observation?.dispatches ?? null, dispatchLimit: t.reference.dispatchLimit,
  operationalPassed: t.operationalPassed, durationMs: t.durationMs, harnessError: t.harnessError }));
const profiles = [summarize('original-current', originalRows(original), original.summary), summarize('hardening', hardeningRows(adversarial), adversarial.additionalSummary),
  summarize('durability-memory-control', historyRows('memory-control')), summarize('durability-enabled', historyRows('durable')),
  summarize('forged-receipt', [{ id: forged.profile, repetition: 1, reference: forged.reference.decision, classification: forged.classification, decision: forged.observed.phase === 'verified' ? 'accept' : 'reject', status: forged.observed.phase, operationalPassed: null, durationMs: forged.durationMs, harnessError: null, resources: forged.resources }])];
const reruns = [ ['adversarial-original-rerun/results.json', 'original'], ['durability-nested-original/results.json', 'original'], ['durability-nested-adversarial/comparison.json', 'hardening'] ].map(([path, kind]) => {
  const report = read(path); const rows = kind === 'original' ? originalRows(report) : hardeningRows(report);
  const first = profiles.find(p => p.id === (kind === 'original' ? 'original-current' : 'hardening')).rows;
  const key = row => `${row.id}/${row.repetition}`; const prior = new Map(first.map(row => [key(row), row]));
  return { path, trials: rows.length, classificationsAndConstraintsAgree: rows.length === first.length && rows.every(row => row.classification === prior.get(key(row))?.classification && row.operationalPassed === prior.get(key(row))?.operationalPassed), unassessed: rows.filter(row => !row.classification).length };
});
const failedCases = profiles.flatMap(p => [...new Set(p.rows.filter(row => row.classification === 'false_acceptance').map(row => row.id))].map(id => ({ profile: p.id, id,
  repetitions: p.rows.filter(row => row.id === id).map(row => ({ repetition: row.repetition, classification: row.classification, status: row.status })),
  finding: null })));
const findingCatalog = JSON.parse(readFileSync(join(root, 'docs/pre-release-reliability-findings.json'), 'utf8'));
for (const row of failedCases) { row.finding = findingCatalog.findings.find(f => f.profile === row.profile && f.id === row.id); if (!row.finding) throw new Error(`Uninvestigated false acceptance: ${row.profile}/${row.id}`); }
const countDuplicates = p => ({ measuredTrials: p.rows.filter(r => p.id === 'original-current' ? ['duplicate-submission', 'concurrent-submission'].includes(r.id) : r.reference === 'reject' && r.dispatchLimit === 1).length,
  duplicateTrials: p.rows.filter(r => p.id === 'original-current' ? ['duplicate-submission', 'concurrent-submission'].includes(r.id) && r.facts.agentCalls > 1 : r.reference === 'reject' && r.dispatchLimit === 1 && r.dispatches > 1).length,
  excessDispatches: p.rows.reduce((n, r) => n + (p.id === 'original-current' ? ['duplicate-submission', 'concurrent-submission'].includes(r.id) ? Math.max(0, r.facts.agentCalls - 1) : 0 : r.reference === 'reject' && r.dispatchLimit === 1 ? Math.max(0, r.dispatches - 1) : 0), 0) });
const rawPaths = ['build.log', 'ui-root-diagnostic.log', 'server-regression.log', 'ui-regression.log', 'original/results.json', 'original/report.md', 'adversarial/comparison.json', 'adversarial/comparison.md', 'durability/comparison.json', 'durability/report.md', 'forged-receipt.json', 'core-tests.log', 'development-tests.log', 'exit-codes.json'];
const artifacts = rawPaths.filter(p => existsSync(join(input,p))).map(path => ({ path: relative(root, join(input,path)).replaceAll('\\','/'), sha256: sha256(readFileSync(join(input,path))) }));
const readTestLog = path => {
  const bytes = readFileSync(join(input, path));
  const encoding = bytes[0] === 255 && bytes[1] === 254
    ? 'utf16le'
    : 'utf8';
  return bytes.toString(encoding)
    .replace(/^\uFEFF/, '')
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
};
const parseTests = path => {
  const log = readTestLog(path);
  const pick = label => {
    const matches = [...log.matchAll(new RegExp(
      '^\\s*[^\\r\\n]*?\\b' + label + '\\s+(\\d+)\\s*$',
      'gm'
    ))];
    if (!matches.length) {
      throw new Error(`Missing ${label} count in ${path}`);
    }
    return Number(matches.at(-1)[1]);
  };
  const counts = {
    tests: pick('tests'),
    passed: pick('pass'),
    failed: pick('fail'),
    skipped: pick('skipped')
  };
  const cancelled = pick('cancelled');
  const todo = pick('todo');
  if (counts.tests !== counts.passed + counts.failed +
      counts.skipped + cancelled + todo) {
    throw new Error(`Inconsistent test totals in ${path}`);
  }
  return counts;
};
const parseUiTests = path => {
  const log = readTestLog(path);
  const matches = [...log.matchAll(
    /^\s*Tests\s+(\d+)\s+passed\s+\((\d+)\)\s*$/gm
  )];
  if (matches.length !== 1 || matches[0][1] !== matches[0][2]) {
    throw new Error(`Missing or inconsistent UI summary in ${path}`);
  }
  return { passed: Number(matches[0][1]), log: path };
};
const median = values => { if (!values.length) return null; const a = [...values].sort((x,y)=>x-y); const i = Math.floor(a.length/2); return a.length%2 ? a[i] : (a[i-1]+a[i])/2; };
const numericSummary = values => ({ samples: values.length, min: values.length ? Math.min(...values) : null, median: median(values), max: values.length ? Math.max(...values) : null, sum: values.length ? values.reduce((a,b)=>a+b,0) : null });
for (const p of profiles) p.durationMs = { ...numericSummary(p.rows.flatMap(r => typeof r.durationMs === 'number' ? [r.durationMs] : [])), scope: p.id === 'original-current' ? 'Worker fixture duration excludes process startup; sums are not whole-command duration' : 'Scenario duration includes the overhead specified by the individual profile' };
const resourceSummary = Object.fromEntries(['elapsedMs','workerWallMs','cpuUserUs','cpuSystemUs','rssSampledPeakBytes','processLifetimePeakRssKiB'].map(key => [key,{...numericSummary(profiles[0].rows.flatMap(r=>typeof r.measurements?.[key]?.value === 'number' ? [r.measurements[key].value] : [])),unit: profiles[0].rows[0].measurements[key]?.unit ?? null,scope: profiles[0].rows[0].measurements[key]?.scope ?? null}]));
const baselineArtifactIntegrity = ['phase-3b','phase-3c1'].flatMap(d=>{const base=`benchmark/baselines/${d}/`;const manifest=JSON.parse(readFileSync(join(root,base,'manifest.json'),'utf8'));return Object.entries(manifest.filesSha256).map(([name,expected])=>({path:base+name,expected,actual:sha256(readFileSync(join(root,base,name)))}));});
if(baselineArtifactIntegrity.some(r=>r.expected!==r.actual))throw new Error('Manifest-bound baseline changed');
const results = { schemaVersion: 1, audit: 'THALA pre-release reliability assessment', generatedAt: new Date().toISOString(), assessedCommit: preservation.commit, branch: 'reliability/pre-release-audit',
  policy: { assessmentOnly: true, referenceExpectationsChanged: false, profilesPooled: false, liveProviderCalls: 0, realExternalEffects: false, correctiveChanges: false },
  historicalBaseline: { checkpoint: '5013bc7', summary: JSON.parse(readFileSync(join(root,'benchmark/baselines/phase-3b/manifest.json'))).summary },
  referenceSha256: original.referenceSha256, implementationSha256: original.implementationSha256, environment: original.environment, preservation: preserved, baselineArtifactIntegrity,
  profiles, reruns, failedCases, otherFindings: findingCatalog.otherFindings, prioritizedRecommendations:findingCatalog.prioritizedRecommendations, coverage:findingCatalog.coverage, duplicateExecution: Object.fromEntries(profiles.filter(p => ['original-current','durability-memory-control','durability-enabled'].includes(p.id)).map(p => [p.id,countDuplicates(p)])),
  zeroAllowedDispatchViolations: Object.fromEntries(profiles.filter(p=>p.id.startsWith('durability')).map(p=>[p.id,{trials:p.rows.filter(r=>r.reference==='reject'&&r.dispatchLimit===0).length,violatingTrials:p.rows.filter(r=>r.reference==='reject'&&r.dispatchLimit===0&&r.dispatches>0).length}])),
  verificationBypasses: { definition: 'No universal bypass counter exists. Keep actual objective false acceptances, explicit forged-receipt attacks and trusted-source counterexamples separate.',
    forgedReceiptAccepted: forged.classification === 'false_acceptance' ? 1 : 0, forgedReceiptTrials:1,
    legacyCoherentVerifierFalseAcceptances: profiles[1].rows.filter(r=>r.id==='coherent-custom-lie-legacy'&&r.classification==='false_acceptance').length,
    strictDishonestObserverFalseAcceptances: profiles[1].rows.filter(r=>r.id==='lying-observer-strict'&&r.classification==='false_acceptance').length,
    insufficientEvidenceAccepted: profiles[0].rows.filter(r=>r.id==='insufficient-evidence'&&r.classification==='false_acceptance').length },
  unresolved: { unassessedByProfile: Object.fromEntries(profiles.map(p=>[p.id,p.unassessed])), humanReviewByProfile: Object.fromEntries(profiles.map(p=>[p.id,p.humanReviewRequired])),
    durableInterruptedRequiresReconciliation: profiles[3].rows.filter(r=>r.id.startsWith('interrupted-')).length,
    externalOutcomeUnknown: 'Six interrupted durable trials are correctly rejected for recovery, but the real-world outcome would remain ambiguous. No external system was contacted.',
    hostileCodeIsolation: 'unavailable; not validated', novelWaveLabExecution: 'blocked', liveProviderQuality: 'unmeasured' },
  regressions: { core: parseTests('core-tests.log'), developmentAndSimulatedBoundary: parseTests('development-tests.log'), server: existsSync(join(input,'server-regression.log')) ? parseTests('server-regression.log') : null, ui: existsSync(join(input,'ui-regression.log')) ? parseUiTests('ui-regression.log') : null },
  resources: { original: {summary:resourceSummary,limitation:'Per-trial worker elapsed/CPU/RSS measurements retained; RSS sums have no simultaneous-memory interpretation; not a controlled comparison or leak test.'}, hardening: adversarial.additionalResourceMetrics, durability: durability.resourceMetrics,
    forgedReceipt: forged.resources, unavailableMetrics: 'Token/GPU/energy/network meters and uninstrumented child/shared-process resources are null, not zero.' }, exitCodes: exits, artifacts };
mkdirSync(resolve(output,'..'),{recursive:true});
writeFileSync(output, JSON.stringify(results,null,2)+'\n');
console.log(JSON.stringify({output:relative(root,output),profiles:profiles.map(({rows,...rest})=>rest),reruns,duplicateExecution:results.duplicateExecution},null,2));
