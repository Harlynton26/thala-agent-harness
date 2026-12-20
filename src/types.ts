export interface AgentConfig {
  readonly id: string;
  readonly description: string;
  readonly model: string;
}

export interface TaskSpec {
  readonly id: string;
  readonly agentId: string;
  readonly instruction: string;
  readonly input: string;
  readonly acceptanceCriteria: readonly AcceptanceCriterion[];
  /** Explicit handoff from an earlier, successfully verified task. */
  readonly handoffFrom?: string;
}

export interface ModelRequest {
  readonly model: string;
  readonly instruction: string;
  readonly input: string;
  readonly handoff: string | undefined;
}

export interface ModelResponse { readonly text: string }
export interface ModelAdapter {
  generate(request: ModelRequest): Promise<ModelResponse>;
}

export interface AcceptanceCriterion {
  readonly id: string;
  readonly description: string;
  readonly verifierId: string;
  readonly expected: string;
}

export interface VerificationEvidence {
  readonly description: string;
  readonly expected: string;
  readonly actual: string;
}

export interface VerifierResult {
  readonly passed: boolean;
  readonly reason: string;
  readonly evidence: readonly VerificationEvidence[];
}

/** Trusted code supplied by the application, independently callable from agents. */
export interface Verifier {
  readonly id: string;
  verify(context: Readonly<{ criterion: AcceptanceCriterion; output: string }>): Promise<VerifierResult>;
}

export interface CriterionResult {
  readonly criterionId: string;
  readonly verifierId: string;
  readonly status: 'passed' | 'failed' | 'error';
  readonly reason: string;
  readonly evidence: readonly VerificationEvidence[];
  readonly errorCode?: 'invalid_result' | 'verifier_error';
}

export interface Verification {
  readonly status: 'passed' | 'failed';
  readonly criteria: readonly CriterionResult[];
}

export interface Agent {
  readonly config: AgentConfig;
  execute(task: TaskSpec, handoff: string | undefined): Promise<string>;
}

export type TaskResult =
  | { readonly taskId: string; readonly agentId: string; readonly status: 'succeeded'; readonly output: string; readonly verification: Verification }
  | { readonly taskId: string; readonly agentId: string; readonly status: 'failed'; readonly failureKind: 'execution'; readonly error: string }
  | { readonly taskId: string; readonly agentId: string; readonly status: 'failed'; readonly failureKind: 'verification'; readonly output: string; readonly verification: Verification; readonly error: string }
  | { readonly taskId: string; readonly agentId: string; readonly status: 'skipped'; readonly reason: string };

export interface ExecutionResult {
  readonly runId: string;
  readonly status: 'succeeded' | 'failed';
  readonly results: readonly TaskResult[];
}

export type EventType = 'run.started' | 'task.started' | 'task.handoff' | 'task.verified' | 'task.verification_failed' | 'task.succeeded' | 'task.failed' | 'task.skipped' | 'run.finished';
export interface ExecutionEvent {
  readonly timestamp: string;
  readonly runId: string;
  readonly type: EventType;
  readonly taskId?: string;
  readonly agentId?: string;
  readonly sourceTaskId?: string;
  readonly status?: 'succeeded' | 'failed';
  readonly failureKind?: 'execution' | 'verification';
}
/** Synchronous sink. Sink failures reject the run: logging is required. */
export interface ExecutionLogger { log(event: ExecutionEvent): void }
