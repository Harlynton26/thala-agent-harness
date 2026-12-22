import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { AgentRegistry } from '../../dist/src/registry.js';
import { MockAgent } from '../../dist/src/mock.js';
import { SequentialOrchestrator } from '../../dist/src/orchestrator.js';
import { VerificationEngine, textEqualsVerifier } from '../../dist/src/verification.js';
import type { ModelAdapter, TaskSpec, ExecutionEvent } from '../../dist/src/types.js';
import type { AgentInfo, Snapshot, Workflow, WorkflowId, RunView } from './contracts.js';

const agents: readonly AgentInfo[] = Object.freeze([
  { id: 'oracle', name: 'ORACLE', role: 'Signal cartographer', glyph: '01' },
  { id: 'nautilus', name: 'NAUTILUS', role: 'Pattern analyst', glyph: '02' },
  { id: 'aegis', name: 'AEGIS', role: 'Report custodian', glyph: '03' },
]);
const outputs = ['SIGNAL: ATLAS-07', 'PATTERN: STABLE', 'REPORT: VERIFIED'] as const;
function tasks(): TaskSpec[] {
  return agents.map((agent, i) => ({
    id: ['survey', 'analyze', 'seal'][i]!, agentId: agent.id,
    instruction: ['Map the signal', 'Analyze the handoff', 'Seal the report'][i]!, input: 'Offline ATLAS fixture',
    ...(i ? { handoffFrom: ['survey', 'analyze'][i - 1]! } : {}),
    acceptanceCriteria: [{ id: 'exact-text', description: 'Candidate must match the approved reference exactly.', verifierId: 'text.equals', expected: outputs[i]! }],
  }));
}
const workflows: readonly Workflow[] = [
  { id: 'atlas-survey', name: 'ATLAS / Signal survey', description: 'Three mock agents. Two verified handoffs. One evidence trail.', tasks: tasks() },
  { id: 'verification-check', name: 'ATLAS / Verification challenge', description: 'An incorrect nonempty candidate demonstrates the verification gate.', tasks: tasks() },
];

/** Application-only coordinator. No provider, subprocess, disk, or model API access. */
export class CommandController {
  private run: RunView | null = null;
  private aborter: AbortController | undefined;
  private pending: Promise<void> = Promise.resolve();
  private listeners = new Set<(snapshot: Snapshot) => void>();
  constructor(private readonly pacing = { agentMs: 1800, verifierMs: 350 }) {}
  snapshot(): Snapshot { return structuredClone({ agents, workflows, run: this.run }); }
  subscribe(listener: (snapshot: Snapshot) => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
  private publish(): void {
    for (const listener of this.listeners) {
      try { listener(this.snapshot()); } catch { this.listeners.delete(listener); }
    }
  }
  start(id: WorkflowId): void {
    if (this.aborter) throw new Error('A workflow is already active');
    const workflow = workflows.find(item => item.id === id);
    if (!workflow) throw new Error('Unknown workflow');
    const aborter = new AbortController();
    this.aborter = aborter;
    const run: RunView = { workflowId: id, status: 'running', startedAt: new Date().toISOString(), durationMs: 0, taskDurations: {}, events: [] };
    this.run = run;
    const began = performance.now();
    const taskStarts = new Map<string, number>();
    const adapter: ModelAdapter = { generate: async request => {
      await delay(this.pacing.agentMs, undefined, { signal: request.signal });
      const index = agents.findIndex(agent => agent.id === request.model);
      return { text: id === 'verification-check' && index === 1 ? 'PATTERN: UNCONFIRMED' : outputs[index]! };
    } };
    const registry = new AgentRegistry();
    for (const agent of agents) registry.register(new MockAgent({ id: agent.id, description: agent.role, model: agent.id }, adapter));
    const verifier = new VerificationEngine([{ id: textEqualsVerifier.id, verify: async context => {
      await delay(this.pacing.verifierMs, undefined, { signal: context.signal });
      return textEqualsVerifier.verify(context);
    } }]);
    const log = (event: ExecutionEvent): void => {
      run.events.push(event);
      if (run.events.length > 128) run.events.shift();
      run.durationMs = performance.now() - began;
      if (event.type === 'task.started' && event.taskId) taskStarts.set(event.taskId, performance.now());
      if (event.taskId && ['task.succeeded', 'task.failed', 'task.cancelled', 'task.timed_out'].includes(event.type)) {
        run.taskDurations[event.taskId] = performance.now() - (taskStarts.get(event.taskId) ?? began);
      }
      this.publish();
    };
    const engine = new SequentialOrchestrator(registry, { log }, verifier);
    this.pending = engine.run(workflow.tasks, { signal: aborter.signal, timeoutMs: 20_000, taskTimeoutMs: 6_000 })
      .then(result => { run.result = result; run.status = result.status; })
      .catch(() => { run.status = 'error'; run.error = 'The local engine could not finish this workflow.'; })
      .finally(() => {
        run.durationMs = performance.now() - began;
        this.aborter = undefined;
        this.publish();
      });
  }
  cancel(): void {
    if (!this.aborter) throw new Error('No active workflow');
    this.aborter.abort();
  }
  async settled(): Promise<void> { await this.pending; }
  async close(): Promise<void> { this.aborter?.abort(); await this.pending; this.listeners.clear(); }
}
