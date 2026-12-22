import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { references, suiteVersion } from './reference.js';
import { isolatedTrial } from './isolate.js';
import { markdownReport } from './report.js';
import { sources } from './sources.js';
import type { BenchmarkReport, Trial } from './types.js';

async function implementationHash(): Promise<string> {
  const hash = createHash('sha256');
  for (const directory of ['../src/', './']) {
    const root = fileURLToPath(new URL(directory, import.meta.url));
    for (const name of (await readdir(root)).filter(name => name.endsWith('.js')).sort()) { hash.update(directory + name); hash.update(await readFile(join(root, name))); }
  }
  return hash.digest('hex');
}
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== '--repetitions' || !/^(?:[1-9]|10)$/.test(args[1]!))) throw new Error('Usage: npm run benchmark -- [--repetitions 1..10]');
  const repetitions = args.length ? Number(args[1]) : 3;
  const trials: Trial[] = [];
  for (const reference of references) {
    for (let repetition = 1; repetition <= repetitions; repetition++) {
      let trial: Trial;
      try { trial = await isolatedTrial(reference, repetition); }
      catch { trial = { caseId: reference.id, repetition, observation: null, evaluation: null, measurements: {}, harnessError: 'Unable to construct local benchmark worker' }; }
      trials.push(trial);
      console.log(`${reference.id} [${repetition}/${repetitions}]: ${trial.evaluation?.classification ?? 'HARNESS_ERROR'}${trial.evaluation && !trial.evaluation.meetsReference ? ' — REFERENCE NOT MET' : ''}`);
    }
  }
  const summary: BenchmarkReport['summary'] = { correct_acceptance: 0, correct_rejection: 0, false_acceptance: 0, false_rejection: 0, harness_errors: 0, operational_failures: 0 };
  for (const trial of trials) {
    if (trial.evaluation) { summary[trial.evaluation.classification]++; if (trial.evaluation.checks.some(check => !check.passed)) summary.operational_failures++; }
    else summary.harness_errors++;
  }
  const report: BenchmarkReport = { schemaVersion: 1, suiteVersion, generatedAt: new Date().toISOString(),
    referenceSha256: createHash('sha256').update(JSON.stringify(references)).digest('hex'), implementationSha256: await implementationHash(),
    environment: { node: process.version, platform: process.platform, arch: process.arch, logicalCpus: availableParallelism(), isolation: 'Fresh direct-child process per trial; sequential; no complete process-tree or OS network isolation claim' },
    repetitions, references, trials, sources, summary };
  const output = fileURLToPath(new URL('../../artifacts/reliability-benchmark/', import.meta.url));
  await mkdir(output, { recursive: true });
  await writeFile(join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  await writeFile(join(output, 'report.md'), markdownReport(report));
  console.log(JSON.stringify(summary));
  console.log('Reports: artifacts/reliability-benchmark/results.json and report.md');
  if (trials.some(trial => trial.harnessError || !trial.evaluation?.meetsReference)) process.exitCode = 1;
}
void main().catch(error => { console.error(error instanceof Error && error.message.startsWith('Usage:') ? error.message : 'Benchmark invocation or report infrastructure failed'); process.exitCode = 2; });
