import { randomUUID } from 'node:crypto';
import { AgentRegistry, requireText } from './registry.js';
import { VerificationEngine } from './verification.js';
import type { ExecutionEvent, ExecutionLogger, ExecutionResult, TaskResult, TaskSpec } from './types.js';

export class SequentialOrchestrator {
  constructor(private readonly registry: AgentRegistry, private readonly logger: ExecutionLogger, private readonly verifier: VerificationEngine) {}

  async run(tasks: readonly TaskSpec[]): Promise<ExecutionResult> {
    if (!Array.isArray(tasks) || tasks.length === 0) throw new Error('At least one task is required');
    // Validate and snapshot the whole plan before any agent or logger side effects.
    const seen = new Set<string>();
    const plan = Array.from(tasks, task => {
      if (!task) throw new Error('Task is required');
      for (const key of ['id', 'agentId', 'instruction'] as const) requireText(task[key], `Task ${key}`);
      if (typeof task.input !== 'string') throw new Error('Task input must be a string');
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
    let failed = false;
    emit({ type: 'run.started' });
    for (const { task, agent } of plan) {
      const identity = { taskId: task.id, agentId: task.agentId };
      if (failed) {
        results.push({ ...identity, status: 'skipped', reason: 'An earlier task failed' });
        emit({ ...identity, type: 'task.skipped' });
        continue;
      }
      emit({ ...identity, type: 'task.started' });
      const handoff = task.handoffFrom === undefined ? undefined : outputs.get(task.handoffFrom);
      if (task.handoffFrom !== undefined) emit({ ...identity, type: 'task.handoff', sourceTaskId: task.handoffFrom });
      let result: TaskResult;
      let output: string;
      try {
        output = await agent.execute(task, handoff);
        if (typeof output !== 'string') throw new Error('Agent output must be a string');
      } catch (error) {
        failed = true;
        result = { ...identity, status: 'failed', failureKind: 'execution', error: error instanceof Error ? error.message : String(error) };
        results.push(result);
        emit({ ...identity, type: 'task.failed', failureKind: 'execution' });
        continue;
      }
      const verification = await this.verifier.verify(task.acceptanceCriteria, output);
      if (verification.status === 'passed') {
        outputs.set(task.id, output);
        result = { ...identity, status: 'succeeded', output, verification };
      } else {
        failed = true;
        result = { ...identity, status: 'failed', failureKind: 'verification', output, verification,
          error: verification.criteria.filter(c => c.status !== 'passed').map(c => `${c.criterionId}: ${c.reason}`).join('; ') };
      }
      results.push(result);
      // Keep logger failures outside the agent error boundary.
      if (result.status === 'succeeded') emit({ ...identity, type: 'task.verified' });
      else emit({ ...identity, type: 'task.verification_failed', failureKind: 'verification' });
      emit({ ...identity, type: result.status === 'succeeded' ? 'task.succeeded' : 'task.failed', ...(result.status === 'failed' ? { failureKind: result.failureKind } : {}) });
    }
    const status = failed ? 'failed' : 'succeeded';
    emit({ type: 'run.finished', status });
    return { runId, status, results };
  }
}
