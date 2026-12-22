import { performance } from 'node:perf_hooks';
import { SubprocessExecutor } from '../../dist/src/index.js';
import type { FunctionalPreset, FunctionalEvidence, FunctionalReview } from './development-contracts.js';
/** Independently callable, no agents. Caller must establish separate human authorization. */
export async function executeFunctionalCheck(preset: FunctionalPreset, workspace: string, review: FunctionalReview, signal: AbortSignal): Promise<FunctionalEvidence> {
  preset=structuredClone(preset);review=structuredClone(review);
  if (workspace !== review.workingDirectory || JSON.stringify(review.command) !== JSON.stringify({executable:preset.executable,args:preset.args,timeoutMs:preset.timeoutMs}) || review.expectedStdout !== preset.expectedStdout) throw new Error('Functional execution differs from reviewed command');
  signal.throwIfAborted(); const began = performance.now();
  const execution = await new SubprocessExecutor({ executable: preset.executable, workingDirectory: workspace, approvedWorkingDirectories: [workspace], timeoutMs: preset.timeoutMs, maxStdoutBytes: 16384, maxStderrBytes: 4096, inheritEnvironment: ['SYSTEMROOT','WINDIR','TEMP','TMP'] }).execute({ args: preset.args, signal });
  const passed = !signal.aborted && execution.status === 'succeeded' && execution.exitCode === 0 && execution.stdout === preset.expectedStdout && !execution.stdoutTruncated && !execution.stderrTruncated;
  return { passed, reason: passed ? 'Host-established stdout reference and exit code matched; scoped files must also remain unchanged.' : `Functional check rejected: ${execution.status}; exit code or exact stdout reference did not establish acceptance.`, durationMs: performance.now() - began, execution, files: review.files, reviewDigest: review.digest, verifier: 'host.process-exact.v1' };
}
