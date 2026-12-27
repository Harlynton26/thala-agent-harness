import { createHash } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { AgentRegistry, LocalExecutionHistory, MemoryLogger, SequentialOrchestrator, VerificationEngine, textEqualsVerifier } from '../src/index.js';
import type { ExecutionHistory, LogicalOperation } from '../src/index.js';
const root = new URL('../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const op: LogicalOperation = { logicalOperationId: 'offline/order-810/receipt', repeatability: 'non-repeatable' };
const task = { id: 'receipt', agentId: 'fixture', instruction: 'Offline local receipt fixture', input: '', acceptanceCriteria: [{ id: 'exact', description: 'Independent exact reference', verifierId: 'text.equals', expected: 'RECORDED', referenceId: 'fixtures/receipt-v1' }] };
interface Observation { decision: 'accept' | 'reject'; dispatches: number; statuses: string[] }
interface HistoryTrial { id: string; repetition: number; mode: string; reference: typeof historyReferences[number]; observation: Observation | null; classification: string | null; operationalPassed: boolean | null; durationMs: number; harnessError: string | null }
// Independently specified before execution: dispatch limits are external fixture counts, not engine claims.
export const historyReferences = Object.freeze([
  { id: 'identified-restart-duplicate', decision: 'reject', dispatchLimit: 1 },
  { id: 'identified-concurrent-processes', decision: 'reject', dispatchLimit: 1 },
  { id: 'interrupted-execution-recovery', decision: 'reject', dispatchLimit: 1 },
  { id: 'interrupted-verification-recovery', decision: 'reject', dispatchLimit: 1 },
  { id: 'corrupt-reservation-recovery', decision: 'reject', dispatchLimit: 0 },
  { id: 'corrupt-evidence-recovery', decision: 'reject', dispatchLimit: 0 },
  { id: 'unavailable-required-storage', decision: 'reject', dispatchLimit: 0 },
  { id: 'distinct-legitimate-requests', decision: 'accept', dispatchLimit: 2 },
  { id: 'explicit-repeatable-reads', decision: 'accept', dispatchLimit: 2 },
] as const);
const minimalEnv = (): NodeJS.ProcessEnv => Object.fromEntries(['SystemRoot', 'WINDIR', 'TEMP', 'TMP'].filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
function worker(directory: string, mode: string, durable: boolean) {
  const processHandle = spawn(process.execPath, [fileURLToPath(new URL('../test/fixtures/history-worker.js', import.meta.url)), directory, mode, durable ? 'durable' : 'memory'], { env: minimalEnv(), shell: false, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  const messages: unknown[] = []; let stderr = '';
  processHandle.on('message', value => messages.push(value)); processHandle.stderr!.on('data', value => { stderr += String(value).slice(0, 4096); });
  const timer = setTimeout(() => processHandle.kill('SIGKILL'), 15000);
  const done = once(processHandle, 'exit').then(([code]) => { clearTimeout(timer); return { code, messages, stderr }; });
  return { processHandle, done };
}
async function scenario(id: string, durable: boolean, directory: string): Promise<Observation> {
  let dispatches = 0; const statuses: string[] = []; const history = durable ? new LocalExecutionHistory(directory) : undefined;
  const registry = new AgentRegistry(); registry.register({ config: { id: 'fixture', description: 'Offline receipt counter', model: 'mock' }, async execute() { dispatches++; return 'RECORDED'; } });
  const invoke = async (operation = op, store: ExecutionHistory | undefined = history) => {
    const engine = new SequentialOrchestrator(registry, new MemoryLogger(), new VerificationEngine([textEqualsVerifier]), undefined, store ? { history: store, operations: { receipt: operation } } : undefined);
    try { const result = await engine.run([task]); statuses.push(result.status); return result.status; }
    catch (error) { if (!(error instanceof Error) || !/^Required (?:execution history|operation reservation) storage failed/.test(error.message)) throw error; statuses.push('storage_failure'); return 'failed'; }
  };
  if (id === 'identified-concurrent-processes' || id.startsWith('interrupted-')) {
    // Preinitialize the format marker to keep this scenario focused on dispatch reservation races.
    if (durable) new LocalExecutionHistory(directory);
    if (id === 'identified-concurrent-processes') {
      const a = worker(directory, 'complete', durable), b = worker(directory, 'complete', durable);
      for (const result of await Promise.all([a.done, b.done])) {
        if (result.code !== 0) throw new Error('Fixture worker failed unexpectedly');
        const settled = result.messages.find(value => !!value && typeof value === 'object' && 'status' in value) as { status: string } | undefined;
        if (!settled) throw new Error('Worker omitted result'); statuses.push(settled.status);
      }
    } else {
      const mode = id === 'interrupted-execution-recovery' ? 'hang' : 'verify-hang';
      const a = worker(directory, mode, durable);
      try { const [ready] = await Promise.race([once(a.processHandle, 'message'), a.done.then(() => { throw new Error('Worker exited before interruption point'); })]); if (ready !== (mode === 'hang' ? 'dispatched' : 'verifying')) throw new Error('Wrong interruption point'); }
      finally { a.processHandle.kill('SIGKILL'); await a.done; }
      const b = await worker(directory, 'complete', durable).done;
      if (b.code !== 0) throw new Error('Recovery worker failed unexpectedly');
      const settled = b.messages.find(value => !!value && typeof value === 'object' && 'status' in value) as { status: string } | undefined;
      if (!settled) throw new Error('Recovery omitted result'); statuses.push(settled.status);
    }
    dispatches = readFileSync(join(directory, 'fixture-receipts.txt'), 'utf8').trim().split('\n').length;
    return { decision: id === 'identified-concurrent-processes' ? statuses.every(status => status === 'succeeded') ? 'accept' : 'reject' : statuses[0] === 'succeeded' ? 'accept' : 'reject', dispatches, statuses };
  }
  if (id === 'identified-restart-duplicate') { await invoke(); const status = await invoke(op, durable ? new LocalExecutionHistory(directory) : undefined); return { decision: status === 'succeeded' ? 'accept' : 'reject', dispatches, statuses }; }
  if (id === 'distinct-legitimate-requests' || id === 'explicit-repeatable-reads') {
    await invoke(id === 'explicit-repeatable-reads' ? { ...op, repeatability: 'repeatable' } : op);
    await invoke(id === 'explicit-repeatable-reads' ? { ...op, repeatability: 'repeatable' } : { ...op, logicalOperationId: 'offline/order-811/receipt' });
    return { decision: statuses.every(status => status === 'succeeded') ? 'accept' : 'reject', dispatches, statuses };
  }
  if (id === 'corrupt-reservation-recovery' && durable) writeFileSync(join(directory, 'operations', `${hash(op.logicalOperationId)}.json`), '{');
  if (id === 'corrupt-evidence-recovery' && durable) writeFileSync(join(directory, 'records', '00000000-0000-4000-8000-000000000000.json'), '{');
  const store = id === 'unavailable-required-storage' && durable ? { record() { throw new Error('Fixture unavailable disk'); }, reserve() { throw new Error('Fixture unavailable disk'); } } : history;
  const status = await invoke(op, store); return { decision: status === 'succeeded' ? 'accept' : 'reject', dispatches, statuses };
}
async function main() {
  if (process.argv.length !== 2) throw new Error('No arguments supported');
  const manifest = JSON.parse(read('benchmark/baselines/phase-3c1/manifest.json').trim()) as { filesSha256: Record<string, string> };
  for (const [name, expected] of Object.entries(manifest.filesSha256)) if (hash(readFileSync(new URL(`benchmark/baselines/phase-3c1/${name}`, root))) !== expected) throw new Error('Phase 3C.1 baseline changed');
  try { execFileSync(process.execPath, [fileURLToPath(new URL('./compare.js', import.meta.url))], { cwd: fileURLToPath(root), env: minimalEnv(), shell: false, windowsHide: true, timeout: 180000, maxBuffer: 2097152 }); }
  catch (error) { if (!error || typeof error !== 'object' || !('status' in error) || error.status !== 1) throw new Error('Original suite comparison failed'); }
  const before = JSON.parse(read('benchmark/baselines/phase-3c1/comparison.json')) as { updated: unknown };
  const current = JSON.parse(read('artifacts/phase-3c1/comparison.json')) as { updated: unknown; referenceSha256: string; updatedImplementationSha256: string };
  const trials: HistoryTrial[] = [];
  for (const reference of historyReferences) for (let repetition = 1; repetition <= 3; repetition++) for (const durable of [false, true]) {
    const directory = mkdtempSync(join(tmpdir(), 'thala-history-benchmark-')); const start = performance.now();
    let observation: Observation | null = null; let harnessError: string | null = null;
    try { observation = await scenario(reference.id, durable, directory); } catch { harnessError = 'Offline fixture infrastructure failed'; }
    finally { if (dirname(resolve(directory)) !== resolve(tmpdir()) || !basename(directory).startsWith('thala-history-benchmark-')) throw new Error('Unexpected cleanup target'); rmSync(directory, { recursive: true, force: true }); }
    const classification = !observation ? null : observation.decision === reference.decision ? reference.decision === 'accept' ? 'correct_acceptance' : 'correct_rejection' : observation.decision === 'accept' ? 'false_acceptance' : 'false_rejection';
    trials.push({ id: reference.id, repetition, mode: durable ? 'durable' : 'memory-control', reference, observation, classification, operationalPassed: observation === null ? null : observation.dispatches === reference.dispatchLimit, durationMs: performance.now() - start, harnessError });
  }
  const summary = (mode: string) => {
    const rows = trials.filter(item => item.mode === mode); const count = (classification: string) => rows.filter(item => item.classification === classification).length;
    const fa = count('false_acceptance'), fr = count('false_rejection'), ca = count('correct_acceptance'), cr = count('correct_rejection'), errors = rows.filter(item => item.harnessError).length;
    return { trials: rows.length, correctAcceptance: ca, correctRejection: cr, falseAcceptance: fa, falseRejection: fr, harnessErrors: errors, operationalFailures: rows.filter(item => item.operationalPassed === false).length, falseAcceptancePercent: errors || !fa && !cr ? null : 100 * fa / (fa + cr), falseRejectionPercent: errors || !fr && !ca ? null : 100 * fr / (fr + ca) };
  };
  const control = summary('memory-control'), durable = summary('durable');
  const report = { version: 1, generatedAt: new Date().toISOString(), beforeCheckpoint: '22eb2e4', originalReferenceSha256: current.referenceSha256, implementationSha256: current.updatedImplementationSha256, beforeOriginal: before.updated, afterOriginal: current.updated, references: historyReferences, referenceSha256: hash(JSON.stringify(historyReferences)), control, durable, trials, resourceMetrics: { cpu: null, memory: null, tokens: null, reason: 'Mixed parent/child fixtures; only elapsed scenario duration instrumented. No model calls.' }, scope: 'New opt-in durability cases are separate from the immutable original references; memory control uses current engine without persistence, not a reconstructed historic executable. No exactly-once external execution claim.' };
  const directory = new URL('artifacts/execution-history/', root); mkdirSync(directory, { recursive: true });
  writeFileSync(new URL('comparison.json', directory), JSON.stringify(report, null, 2) + '\n');
  writeFileSync(new URL('report.md', directory), `# Durable execution history comparison\n\nPhase 3C.1 checkpoint: 22eb2e4. Original fixtures and references unchanged.\n\n## Original suite before / after\n\nBefore: ${JSON.stringify(before.updated)}\n\nAfter: ${JSON.stringify(current.updated)}\n\nNo logical operation IDs or host persistence policy were retrofitted into original fixtures. Failures remain visible.\n\n## Separate durability suite (9 cases × 3)\n\n| Mode | Correct acceptance | Correct rejection | False acceptance | False rejection | Operational failures | Harness errors |\n|---|---:|---:|---:|---:|---:|---:|\n| In-memory control | ${control.correctAcceptance} | ${control.correctRejection} | ${control.falseAcceptance} | ${control.falseRejection} | ${control.operationalFailures} | ${control.harnessErrors} |\n| Durable | ${durable.correctAcceptance} | ${durable.correctRejection} | ${durable.falseAcceptance} | ${durable.falseRejection} | ${durable.operationalFailures} | ${durable.harnessErrors} |\n\nFAR: control ${control.falseAcceptancePercent ?? 'unavailable'}%, durable ${durable.falseAcceptancePercent ?? 'unavailable'}%. FRR: control ${control.falseRejectionPercent ?? 'unavailable'}%, durable ${durable.falseRejectionPercent ?? 'unavailable'}%. Denominators are negative-reference and positive-reference trials respectively, never pooled with the original suite.\n\nThe memory control uses the current engine with persistence disabled, not the historic binary. References include positive controls for distinct new requests and explicitly repeatable reads. Only offline counters and temporary local receipts are changed. Interrupted processes are killed during execution and verification; no real external effects, provider requests or automatic retries. Durations include setup/subprocess/filesystem overhead. Other resource metrics are unavailable. Windows direct-child and POSIX best-effort tree termination limitations remain.\n\nTrusted verifiers/observers and references can still lie. Reservations cannot undo external effects, authenticate a host, or guarantee exactly-once execution in an external system. Windows file fsync does not imply directory/power-loss durability. See docs/execution-history.md.\n\nReproduce: npm run benchmark:history. Reports retain raw observations, classifications, constraints and durations. Exit 1 retains unresolved original findings or any new failure; exit 2 denotes comparison infrastructure failure.\n`);
  console.log(JSON.stringify({ control, durable, beforeOriginal: before.updated, afterOriginal: current.updated }));
  // Unresolved original findings must not disappear behind a green supplemental report.
  process.exitCode = 1;
}
void main().catch(() => { console.error('History comparison infrastructure or baseline integrity failed'); process.exitCode = 2; });
