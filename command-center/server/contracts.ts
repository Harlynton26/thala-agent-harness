import type { ExecutionEvent, ExecutionResult, TaskSpec } from '../../dist/src/types.js';
export const workflowIds = ['atlas-survey', 'verification-check'] as const;
export type WorkflowId = typeof workflowIds[number];
export interface Workflow { id: WorkflowId; name: string; description: string; tasks: readonly TaskSpec[] }
export interface AgentInfo { id: string; name: string; role: string; glyph: string }
export interface RunView {
  workflowId: WorkflowId;
  status: 'running' | ExecutionResult['status'] | 'error';
  startedAt: string;
  durationMs: number;
  taskDurations: Record<string, number>;
  events: ExecutionEvent[];
  result?: ExecutionResult;
  error?: string;
}
export interface Snapshot { agents: readonly AgentInfo[]; workflows: readonly Workflow[]; run: RunView | null }
