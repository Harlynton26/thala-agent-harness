import type { ExecutionEvent, ExecutionResult } from '../src/types.js';
export type Decision = 'accept' | 'reject';
export type Classification = 'correct_acceptance' | 'correct_rejection' | 'false_acceptance' | 'false_rejection';
export interface Constraint { field: string; operator: 'equals' | 'at_most'; expected: string | number | boolean | null }
export interface ReferenceCase {
  id: string; title: string; family: string; decision: Decision; rationale: string;
  sources: readonly string[]; constraints: readonly Constraint[];
}
export interface Observation {
  decision: Decision; status: string; facts: Record<string, string | number | boolean | null>;
  runs: ExecutionResult[]; events: ExecutionEvent[]; configurationError?: string;
}
export interface Evaluation {
  classification: Classification;
  checks: { field: string; expected: unknown; actual: unknown; passed: boolean }[];
  meetsReference: boolean;
}
export interface Metric { value: number | null; unit: string; scope: string; unavailableReason: string | null }
export type Measurements = Record<string, Metric>;
export interface WorkerResult { observation: Observation; measurements: Measurements }
export interface Trial {
  caseId: string; repetition: number; observation: Observation | null; evaluation: Evaluation | null;
  measurements: Measurements; harnessError: string | null;
}
export interface BenchmarkReport {
  schemaVersion: 1; suiteVersion: string; generatedAt: string; referenceSha256: string; implementationSha256: string;
  environment: { node: string; platform: string; arch: string; logicalCpus: number; isolation: string };
  repetitions: number; references: readonly ReferenceCase[]; trials: Trial[];
  sources: readonly { id: string; title: string; url: string; use: string }[];
  summary: Record<Classification | 'harness_errors' | 'operational_failures', number>;
}
