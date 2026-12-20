import { randomUUID } from 'node:crypto';
import { AgentRegistry, requireText } from './registry.js';
import { VerificationEngine } from './verification.js';
import { ExecutionControl, validateOptions, validateTimeout } from './execution-control.js';
import { AgentExecutionError } from './adapter-agent.js';
import type { ExecutionEvent, ExecutionLogger, ExecutionMetadata, ExecutionResult, RunOptions, TaskResult, TaskSpec, TokenUsage, Verification } from './types.js';

export class SequentialOrchestrator {
  constructor(private readonly registry: AgentRegistry, private readonly logger: ExecutionLogger, private readonly verifier: VerificationEngine) {}

  async run(tasks: readonly TaskSpec[], options: RunOptions = {}): Promise<ExecutionResult> {
    validateOptions(options);
    validateTimeout(options.taskTimeoutMs, 'taskTimeoutMs');
    // Snapshot options before awaiting any application code.
    const { signal, timeoutMs, taskTimeoutMs } = options;
    if (!Array.isArray(tasks) || tasks.length === 0) throw new Error('At least one task is required');
    // Validate and snapshot the whole plan before any agent or logger side effects.
    const seen = new Set<string>();
    const plan = Array.from(tasks, task => {
      if (!task) throw new Error('Task is required');
      for (const key of ['id', 'agentId', 'instruction'] as const) requireText(task[key], `Task ${key}`);
      if (typeof task.input !== 'string') throw new Error('Task input must be a string');
      validateTimeout(task.timeoutMs, 'Task timeoutMs');
      if (seen.has(task.id)) throw new Error(`Duplicate task: ${task.id}`);
      if (task.handoffFrom !== undefined && !seen.has(task.handoffFrom)) throw new Error(`Handoff must reference an earlier task: ${task.handoffFrom}`);
      const agent = this.registry.get(task.agentId);
      seen.add(task.id);
      const acceptanceCriteria = this.verifier.prepare(task.acceptanceCriteria);
      return { task: Object.freeze({ ...task, acceptanceCriteria }), agent };
    });
    const runId = randomUUID();
    const emit = (event: Omit<ExecutionEvent, 'timestamp' | 'runId'>): void => {
      this.logger.log(Object.freeze({ ...event, timestamp: new Date().toISOString(), runId }));
    };
    const results: TaskResult[] = [];
    const outputs = new Map<string, string>();
    let status: ExecutionResult['status'] = 'succeeded';
    const run = new ExecutionControl({ ...(signal ? { signal } : {}), ...(timeoutMs !== undefined ? { timeoutMs } : {}) }, 'run');
    try {
      emit({ type: 'run.started' });
      for (const { task, agent } of plan) {
        const identity = { taskId: task.id, agentId: task.agentId };
        if (status !== 'succeeded') {
          const reason = status === 'failed' ? 'An earlier task failed' : `An earlier task was ${status}`;
          results.push({ ...identity, status: 'skipped', reason });
          emit({ ...identity, type: 'task.skipped' });
          continue;
        }
        const budget = task.timeoutMs ?? taskTimeoutMs;
        const control = new ExecutionControl({ signal: run.signal, ...(budget !== undefined ? { timeoutMs: budget } : {}) }, 'task');
        let result: TaskResult;
        let stage: 'execution' | 'verification' = 'execution';
        let output: string | undefined;
        let verification: Verification | undefined;
        let execution: ExecutionMetadata | undefined;
        let usage: TokenUsage | undefined;
        try {
          // Logging remains outside task-error catches: sink failures always reject the run.
          emit({ ...identity, type: 'task.started' });
          const handoff = task.handoffFrom === undefined ? undefined : outputs.get(task.handoffFrom);
          if (!control.check() && task.handoffFrom !== undefined) emit({ ...identity, type: 'task.handoff', sourceTaskId: task.handoffFrom });
          try {
            const candidate = await control.wait(() => agent.execute(task, handoff, Object.freeze({ signal: control.signal })));
            if (typeof candidate === 'string') output = candidate;
            else if (candidate && typeof candidate.text === 'string' && (
              (candidate.execution && ['subprocess', 'http'].includes(candidate.execution.kind) && candidate.execution.status === 'succeeded')
              || (!candidate.execution && candidate.usage && typeof candidate.usage === 'object')
            )) {
              output = candidate.text;
              execution = candidate.execution;
              usage = candidate.usage;
            }
            if (typeof output !== 'string') throw new Error('Agent output must be a string');
            control.throwIfStopped();
            stage = 'verification';
            verification = await this.verifier.verify(task.acceptanceCriteria, output, { signal: control.signal });
            control.throwIfStopped();
            if (verification.status === 'passed') {
              result = { ...identity, status: 'succeeded', output, verification };
            } else {
              result = { ...identity, status: 'failed', failureKind: 'verification', output, verification,
                error: verification.criteria.filter(c => c.status !== 'passed').map(c => `${c.criterionId}: ${c.reason}`).join('; ') };
            }
          } catch (error) {
            if (error instanceof AgentExecutionError) { execution = error.execution; usage = error.usage; }
            const stop = control.check();
            if (stop) {
              result = { ...identity, ...stop, stage, ...(output !== undefined ? { output } : {}), ...(verification ? { verification } : {}) };
            } else if (error instanceof AgentExecutionError && (error.execution.status === 'cancelled' || error.execution.status === 'timed_out')) {
              result = { ...identity, status: error.execution.status, scope: error.execution.kind === 'http' ? 'http' : 'subprocess', stage,
                reason: `${error.execution.kind === 'http' ? 'HTTP' : 'Subprocess'} ${error.execution.status}` };
            } else if (stage === 'execution') {
              result = { ...identity, status: 'failed', failureKind: 'execution', error: error instanceof Error ? error.message : String(error) };
            } else {
              // Configuration is prevalidated; an unexpected engine error is not an agent failure.
              throw error;
            }
          }
          // Final acceptance gate: no awaits or application callbacks between check and commit.
          const stop = result.status === 'succeeded' ? control.check() : undefined;
          if (stop) result = { ...identity, ...stop, stage, ...(output !== undefined ? { output } : {}), ...(verification ? { verification } : {}) };
          if (execution) result = { ...result, execution };
          if (usage) result = { ...result, usage };
          if (result.status === 'succeeded') {
            outputs.set(task.id, result.output);
            results.push(result);
            emit({ ...identity, type: 'task.verified' });
            emit({ ...identity, type: 'task.succeeded' });
          } else {
            results.push(result);
            status = result.status;
            if (result.status === 'failed') {
              if (result.failureKind === 'verification') emit({ ...identity, type: 'task.verification_failed', failureKind: 'verification' });
              emit({ ...identity, type: 'task.failed', failureKind: result.failureKind });
            } else if (result.status === 'cancelled' || result.status === 'timed_out') {
              emit({ ...identity, type: result.status === 'cancelled' ? 'task.cancelled' : 'task.timed_out', stage: result.stage, scope: result.scope });
            }
          }
        } finally {
          control.dispose();
        }
      }
      if (status === 'succeeded') status = run.check()?.status ?? status;
      emit({ type: 'run.finished', status });
      return { runId, status, results };
    } finally {
      run.dispose();
    }
  }
}
