import { randomUUID } from 'node:crypto';
import { AgentRegistry, requireText } from './registry.js';
import { VerificationEngine } from './verification.js';
import { ExecutionControl, validateOptions, validateTimeout } from './execution-control.js';
import { AgentExecutionError } from './adapter-agent.js';
import { checkedAgentResult } from './agent-result.js';
import { TaskPolicies } from './task-policy.js';
import type { ExecutionEvent, ExecutionLogger, ExecutionMetadata, ExecutionResult, OrchestrationPolicy, RunOptions, TaskResult, TaskSpec, TokenUsage, Verification } from './types.js';

export class SequentialOrchestrator {
  private readonly policies: TaskPolicies;
  constructor(private readonly registry: AgentRegistry, private readonly logger: ExecutionLogger, private readonly verifier: VerificationEngine, policy?: OrchestrationPolicy) {
    this.policies = new TaskPolicies(verifier, policy);
  }

  async run(tasks: readonly TaskSpec[], options: RunOptions = {}): Promise<ExecutionResult> {
    validateOptions(options);
    validateTimeout(options.taskTimeoutMs, 'taskTimeoutMs');
    if (Object.keys(options).some(key => !['signal', 'timeoutMs', 'taskTimeoutMs'].includes(key))) throw new Error('Unsupported run option');
    // Snapshot options before awaiting any application code.
    const { signal, timeoutMs, taskTimeoutMs } = options;
    if (!Array.isArray(tasks) || tasks.length === 0) throw new Error('At least one task is required');
    // Validate and snapshot the whole plan before any agent or logger side effects.
    const seen = new Set<string>();
    const plan = Array.from(tasks, task => {
      if (!task) throw new Error('Task is required');
      if (![Object.prototype, null].includes(Object.getPrototypeOf(task)) || Object.values(Object.getOwnPropertyDescriptors(task)).some(item => !('value' in item))) throw new Error('Task must be plain data');
      if (Object.keys(task).some(key => !['id', 'agentId', 'instruction', 'input', 'acceptanceCriteria', 'timeoutMs', 'handoffFrom', 'handoffContract'].includes(key))) throw new Error('Unsupported task field');
      for (const key of ['id', 'agentId', 'instruction'] as const) requireText(task[key], `Task ${key}`);
      if (typeof task.input !== 'string') throw new Error('Task input must be a string');
      validateTimeout(task.timeoutMs, 'Task timeoutMs');
      if (seen.has(task.id)) throw new Error(`Duplicate task: ${task.id}`);
      if (task.handoffFrom !== undefined && !seen.has(task.handoffFrom)) throw new Error(`Handoff must reference an earlier task: ${task.handoffFrom}`);
      const agent = this.registry.get(task.agentId);
      seen.add(task.id);
      const requirements = this.policies.prepare(task);
      return { task: Object.freeze({ ...task, acceptanceCriteria: requirements.acceptanceCriteria, ...(requirements.handoffContract.length ? { handoffContract: requirements.handoffContract } : {}) }), agent, requirements };
    });
    const runId = randomUUID();
    let loggerFailed = false;
    const emit = (event: Omit<ExecutionEvent, 'timestamp' | 'runId'>): void => {
      try { this.logger.log(Object.freeze({ ...event, timestamp: new Date().toISOString(), runId })); }
      catch (error) { loggerFailed = true; throw error; }
    };
    const results: TaskResult[] = [];
    const outputs = new Map<string, string>();
    let status: ExecutionResult['status'] = 'succeeded';
    const run = new ExecutionControl({ ...(signal ? { signal } : {}), ...(timeoutMs !== undefined ? { timeoutMs } : {}) }, 'run');
    try {
      emit({ type: 'run.started' });
      for (const { task, agent, requirements } of plan) {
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
        let handoffFailure: Verification | undefined;
        let handoffVerification: Verification | undefined;
        try {
          // Logging remains outside task-error catches: sink failures always reject the run.
          emit({ ...identity, type: 'task.started' });
          const handoff = task.handoffFrom === undefined ? undefined : outputs.get(task.handoffFrom);
          try {
            if (task.handoffFrom !== undefined && task.handoffContract) {
              stage = 'verification';
              const checked = await this.verifier.verify(task.handoffContract, handoff ?? '', { signal: control.signal, subject: 'handoff', identity: { runId, taskId: task.id, sourceTaskId: task.handoffFrom }, requireDeterministic: requirements.requireDeterministic, requireReferences: requirements.requireReferences });
              handoffVerification = checked;
              control.throwIfStopped();
              if (handoff === undefined || checked.status !== 'passed') { handoffFailure = checked; throw new Error('Required handoff contract was not independently established'); }
              emit({ ...identity, type: 'task.handoff_verified', sourceTaskId: task.handoffFrom });
              stage = 'execution';
            }
            if (!control.check() && task.handoffFrom !== undefined) emit({ ...identity, type: 'task.handoff', sourceTaskId: task.handoffFrom });
            const candidate = await control.wait(() => agent.execute(task, handoff, Object.freeze({ signal: control.signal })));
            const normalized = checkedAgentResult(candidate);
            output = normalized.text; execution = normalized.execution; usage = normalized.usage;
            control.throwIfStopped();
            stage = 'verification';
            verification = await this.verifier.verify(task.acceptanceCriteria, output, { signal: control.signal, identity: { runId, taskId: task.id }, requireDeterministic: requirements.requireDeterministic, requireReferences: requirements.requireReferences });
            control.throwIfStopped();
            if (verification.status === 'passed') {
              result = { ...identity, status: 'succeeded', output, verification };
            } else {
              result = { ...identity, status: 'failed', failureKind: 'verification', output, verification,
                error: verification.criteria.filter(c => c.status !== 'passed').map(c => `${c.criterionId}: ${c.reason}`).join('; ') };
            }
          } catch (error) {
            if (loggerFailed) throw error; // Required audit failures are never task outcomes.
            if (error instanceof AgentExecutionError) { execution = error.execution; usage = error.usage; }
            const stop = control.check();
            if (stop) {
              result = { ...identity, ...stop, stage, ...(output !== undefined ? { output } : {}), ...(verification ? { verification } : {}) };
            } else if (error instanceof AgentExecutionError && (error.execution.status === 'cancelled' || error.execution.status === 'timed_out')) {
              result = { ...identity, status: error.execution.status, scope: error.execution.kind === 'http' ? 'http' : 'subprocess', stage,
                reason: `${error.execution.kind === 'http' ? 'HTTP' : 'Subprocess'} ${error.execution.status}` };
            } else if (handoffFailure) {
              result = { ...identity, status: 'failed', failureKind: 'handoff', sourceTaskId: task.handoffFrom!, verification: handoffFailure, error: 'Handoff contract failed or requires human review' };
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
          if (handoffVerification && !(result.status === 'failed' && result.failureKind === 'handoff')) result = { ...result, handoffVerification };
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
              if (result.failureKind === 'handoff') emit({ ...identity, type: 'task.handoff_failed', failureKind: 'handoff', sourceTaskId: result.sourceTaskId });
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
