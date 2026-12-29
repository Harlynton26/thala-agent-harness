import type {
  HarnessConfiguration,
  ModelAdapter,
  AgentDefinition,
  ProcessExecution,
  TokenUsage,
} from "../../dist/src/index.js";
import type { ChangeView } from "./change-contracts.js";
export interface DevelopmentLimits {
  maxRequests: number;
  maxOutputTokens: number;
  runTimeoutMs: number;
  taskTimeoutMs: number;
}
/** Host code only: never construct this factory from browser-supplied commands. */
export interface DevelopmentConnection {
  readonly readiness?: "configured" | "credentials_missing";
  id: string;
  provider: string;
  mode?: "offline" | "live";
  models: string[];
  maxOutputTokens: number;
  create(definition: AgentDefinition, limits: DevelopmentLimits): ModelAdapter;
}
export interface FunctionalCriterion {
  id: string;
  path: string;
  expected: string;
  referenceId: string;
}
export interface FunctionalObservation {
  id: string;
  path: string;
  referenceId: string;
  expectedHash: string;
  actualHash: string | null;
  passed: boolean;
  reason: string;
  observer: "host.file-equals.v1";
}
export interface FunctionalPreset {
  id: string;
  name: string;
  executable: string;
  args: string[];
  timeoutMs: number;
  expectedStdout: string;
  reviewPaths: string[];
  acceptance?: FunctionalCriterion[];
}
export interface DevelopmentHost {
  connections: DevelopmentConnection[];
  checks: FunctionalPreset[];
}
export interface DevelopmentRequest {
  workflowId: string;
  proposalTaskId: string;
  reviewTaskId: string;
  sourcePaths: string[];
  checkId: string;
  purpose?: "proposal-only";
  limits: DevelopmentLimits;
}
export interface SourceVersion {
  path: string;
  version: string;
  bytes: number;
}
export interface FunctionalReview {
  digest: string;
  workingDirectory: string;
  command: { executable: string; args: string[]; timeoutMs: number };
  files: SourceVersion[];
  expectedStdout: string;
  criteria?: FunctionalCriterion[];
}
export interface FunctionalEvidence {
  passed: boolean;
  reason: string;
  durationMs: number;
  execution: ProcessExecution;
  files: SourceVersion[];
  reviewDigest: string;
  verifier: "host.process-exact.v1" | "host.observed.v2";
  observations?: FunctionalObservation[];
}
export type DevelopmentPhase =
  | "proposal_applied"
  | "prepared"
  | "executing"
  | "awaiting_changes"
  | "applying"
  | "awaiting_verification"
  | "verifying"
  | "verified"
  | "execution_failed"
  | "verification_failed"
  | "cancelled"
  | "timed_out"
  | "reconciliation_required";
export interface DevelopmentRun {
  id: string;
  digest: string;
  createdAt: string;
  workspaceId: string;
  workspacePath: string;
  workspaceIdentity: string;
  request: DevelopmentRequest;
  configuration: HarnessConfiguration;
  sources: SourceVersion[];
  verifierSources: SourceVersion[];
  mode: "offline" | "live";
  connections: { id: string; provider: string; model: string }[];
  phase: DevelopmentPhase;
  requestsUsed: number;
  usage?: { taskId: string; tokens: TokenUsage | null; durationMs: number | null }[];
  failureStage?:
    | "agent_execution"
    | "agent_verification"
    | "proposal_ingestion"
    | "functional"
    | "history";
  proposal?: ChangeView;
  review?: FunctionalReview;
  evidence?: FunctionalEvidence;
  reason?: string;
  recovered?: boolean;
}
export interface DevelopmentStatus {
  current: DevelopmentRun | null;
  history: { id: string; phase: DevelopmentPhase; workspaceId: string }[];
  checks: { id: string; name: string }[];
  connections: {
    id: string;
    provider: string;
    models: string[];
    permissions: "read-only";
    maxOutputTokens: number;
  }[];
}
