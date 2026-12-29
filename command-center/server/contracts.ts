import type { ExecutionEvent, ExecutionResult, TaskSpec } from "../../dist/src/types.js";
import type { HarnessConfiguration, ConnectionCapability } from "../../dist/src/configuration.js";
export const workflowIds = ["atlas-survey", "verification-check"] as const;
export type WorkflowId = string;
export interface Workflow {
  id: WorkflowId;
  name: string;
  description: string;
  tasks: readonly TaskSpec[];
}
export interface AgentInfo {
  id: string;
  name: string;
  role: string;
  glyph: string;
  provider?: string;
  connectionId?: string;
  model?: string;
  mode?: "offline" | "live";
  instructions?: string;
  capabilities?: readonly ConnectionCapability[];
}
export interface RoomEntry {
  sequence: number;
  timestamp: string;
  kind: "message" | "event" | "handoff" | "verification" | "human";
  role: "human" | "agent" | "engine";
  text: string;
  taskId?: string;
  agentId?: string;
  redacted: boolean;
  detail?: unknown;
}
export interface HumanBoundary {
  id: string;
  taskId: string;
}
export interface ConnectionInfo {
  readiness?: "configured" | "credentials_missing" | "unconfigured" | "unsupported";
  models?: readonly string[];
  id: string;
  provider: string;
  mode: "offline" | "live";
  enabled: boolean;
  permissions: "read-only";
  capabilities: readonly ConnectionCapability[];
}
export interface RunView {
  workflowId: WorkflowId;
  status: "running" | ExecutionResult["status"] | "error";
  startedAt: string;
  durationMs: number;
  taskDurations: Record<string, number>;
  events: ExecutionEvent[];
  result?: ExecutionResult;
  error?: string;
  id?: string;
  mode?: "offline" | "live";
  room?: RoomEntry[];
  boundary?: HumanBoundary;
  configuration?: HarnessConfiguration;
  recovered?: boolean;
}
export interface Snapshot {
  agents: readonly AgentInfo[];
  workflows: readonly Workflow[];
  run: RunView | null;
  configuration?: HarnessConfiguration;
  connections?: readonly ConnectionInfo[];
  history?: readonly { id: string; workflowId: string; startedAt: string; status: string }[];
  configurationReviewNeeded?: boolean;
}
