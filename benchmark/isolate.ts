import { fork } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { evaluate } from './evaluate.js';
import type { ReferenceCase, Trial, WorkerResult } from './types.js';

export async function isolatedTrial(reference: ReferenceCase, repetition: number): Promise<Trial> {
  const began = performance.now();
  const env: NodeJS.ProcessEnv = {};
  // No inherited API keys, NODE_OPTIONS, proxy settings, shell, or provider profile.
  for (const name of ['SystemRoot', 'WINDIR', 'TEMP', 'TMP']) if (process.env[name] !== undefined) env[name] = process.env[name];
  return new Promise(resolve => {
    const child = fork(fileURLToPath(new URL('./worker.js', import.meta.url)), [reference.id], {
      cwd: fileURLToPath(new URL('../../', import.meta.url)), execPath: process.execPath, execArgv: [], env,
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true, serialization: 'json',
    });
    let packet: WorkerResult | undefined;
    let messageError: string | undefined;
    let timedOut = false;
    let done = false;
    let killWait: ReturnType<typeof setTimeout> | undefined;
    const finish = (error: string | null) => {
      if (done) return;
      done = true; clearTimeout(watchdog); clearTimeout(killWait);
      const measurements = packet?.measurements ?? {};
      measurements.workerWallMs = { value: performance.now() - began, unit: 'ms', scope: 'Includes fresh process startup, imports, IPC and exit', unavailableReason: null };
      if (!packet) measurements.elapsedMs = { value: null, unit: 'ms', scope: 'Worker fixture', unavailableReason: error ?? 'No worker measurement' };
      resolve({ caseId: reference.id, repetition, observation: error ? null : packet!.observation,
        evaluation: error ? null : evaluate(reference, packet!.observation), measurements, harnessError: error });
    };
    const watchdog = setTimeout(() => {
      timedOut = true;
      child.kill(); // Direct fixture child only; no claim of complete process-tree containment.
      killWait = setTimeout(() => {
        try { if (child.connected) child.disconnect(); } catch { /* Best effort. */ }
        child.unref(); finish('watchdog_timeout; direct-child termination unconfirmed');
      }, 1500);
    }, 5000);
    child.on('message', (value: unknown) => {
      if (!value || typeof value !== 'object' || Buffer.byteLength(JSON.stringify(value)) > 1_048_576) { messageError = 'Invalid worker packet'; return; }
      const data = value as Record<string, unknown>;
      if (data.kind === 'error') { messageError = typeof data.reason === 'string' ? data.reason.slice(0, 300) : 'Fixture error'; return; }
      if (packet || data.kind !== 'result' || !data.observation || !data.measurements) { messageError = 'Invalid or duplicate worker packet'; return; }
      packet = data as unknown as WorkerResult;
    });
    child.once('error', () => finish('Unable to start local benchmark worker'));
    child.once('exit', code => finish(timedOut ? 'watchdog_timeout; direct-child termination confirmed' : messageError ?? (code === 0 && packet ? null : `Worker exited without a valid result (code ${code})`)));
  });
}
