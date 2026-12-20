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
  /** Total budget for execution and verification; overrides the run's task default. */
  readonly timeoutMs?: number;
  /** Explicit handoff from an earlier, successfully verified task. */
  readonly handoffFrom?: string;
}

export interface ModelRequest {
  readonly model: string;
  readonly instruction: string;
  readonly input: string;
  readonly handoff: string | undefined;
  readonly signal?: AbortSignal;
}

export interface ExecutionOptions {
  readonly signal?: AbortSignal;
  /** Relative milliseconds, measured with a monotonic clock. Zero expires immediately. */
  readonly timeoutMs?: number;
}

export interface RunOptions extends ExecutionOptions {
  readonly taskTimeoutMs?: number;
}

export interface ExecutionContext { readonly signal: AbortSignal }
export interface Interruption {
  readonly status: 'cancelled' | 'timed_out';
  readonly scope: 'run' | 'task' | 'verification' | 'subprocess' | 'http';
  readonly reason: string;
}

export interface ProcessExecution {
  readonly kind: 'subprocess';
  readonly status: 'succeeded' | 'nonzero_exit' | 'spawn_failed' | 'cancelled' | 'timed_out' | 'output_limit' | 'input_limit' | 'io_error' | 'termination_failed';
  readonly stdout: string;
  readonly stderr: string;
  readonly stdoutBytes: number;
  readonly stderrBytes: number;
  readonly stdoutTruncated: boolean;
  readonly stderrTruncated: boolean;
  readonly exitCode: number | null;
  readonly exitSignal: string | null;
  readonly durationMs: number;
  readonly termination: 'not_requested' | 'confirmed' | 'unconfirmed';
  readonly terminationMode: 'direct-child' | 'process-group';
  readonly errorCode?: string;
}

export interface TokenUsage {
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly totalTokens?: number;
  readonly cachedInputTokens?: number;
  readonly reasoningTokens?: number;
}

export interface HttpExecution {
  readonly kind: 'http';
  readonly status: 'succeeded' | 'not_authorized' | 'missing_credentials' | 'unauthorized' | 'forbidden' | 'rate_limited' | 'http_error' | 'network_error' | 'malformed_response' | 'unexpected_response' | 'incomplete' | 'refused' | 'response_limit' | 'request_limit' | 'cancelled' | 'timed_out';
  readonly httpStatus: number | null;
  readonly durationMs: number;
  readonly requestBytes: number;
  readonly responseBytes: number;
  readonly retryAfterMs?: number;
}

export type ExecutionMetadata = ProcessExecution | HttpExecution;
export interface ModelResponse { readonly text: string; readonly execution?: ExecutionMetadata; readonly usage?: TokenUsage }
export type AgentResponse = { readonly text: string; readonly execution: ExecutionMetadata; readonly usage?: TokenUsage }
  | { readonly text: string; readonly usage: TokenUsage; readonly execution?: ExecutionMetadata };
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
  verify(context: Readonly<{ criterion: AcceptanceCriterion; output: string; signal?: AbortSignal }>): Promise<VerifierResult>;
}

export interface CriterionResult {
  readonly criterionId: string;
  readonly verifierId: string;
  readonly status: 'passed' | 'failed' | 'error' | 'cancelled' | 'timed_out' | 'skipped';
  readonly reason: string;
  readonly evidence: readonly VerificationEvidence[];
  readonly errorCode?: 'invalid_result' | 'verifier_error';
}

export interface Verification {
  readonly status: 'passed' | 'failed' | 'cancelled' | 'timed_out';
  readonly criteria: readonly CriterionResult[];
  readonly interruption?: Interruption;
}

export interface Agent {
  readonly config: AgentConfig;
  execute(task: TaskSpec, handoff: string | undefined, context: ExecutionContext): Promise<string | AgentResponse>;
}

export type TaskResult = (
  | { readonly taskId: string; readonly agentId: string; readonly status: 'succeeded'; readonly output: string; readonly verification: Verification }
  | { readonly taskId: string; readonly agentId: string; readonly status: 'failed'; readonly failureKind: 'execution'; readonly error: string }
  | { readonly taskId: string; readonly agentId: string; readonly status: 'failed'; readonly failureKind: 'verification'; readonly output: string; readonly verification: Verification; readonly error: string }
  | { readonly taskId: string; readonly agentId: string; readonly status: 'cancelled' | 'timed_out'; readonly scope: Interruption['scope']; readonly reason: string; readonly stage: 'execution' | 'verification'; readonly output?: string; readonly verification?: Verification }
  | { readonly taskId: string; readonly agentId: string; readonly status: 'skipped'; readonly reason: string }
  ) & { readonly execution?: ExecutionMetadata; readonly usage?: TokenUsage };

export interface ExecutionResult {
  readonly runId: string;
  readonly status: 'succeeded' | 'failed' | 'cancelled' | 'timed_out';
  readonly results: readonly TaskResult[];
}

export type EventType = 'run.started' | 'task.started' | 'task.handoff' | 'task.verified' | 'task.verification_failed' | 'task.succeeded' | 'task.failed' | 'task.cancelled' | 'task.timed_out' | 'task.skipped' | 'run.finished';
export interface ExecutionEvent {
  readonly timestamp: string;
  readonly runId: string;
  readonly type: EventType;
  readonly taskId?: string;
  readonly agentId?: string;
  readonly sourceTaskId?: string;
  readonly status?: ExecutionResult['status'];
  readonly failureKind?: 'execution' | 'verification';
  readonly stage?: 'execution' | 'verification';
  readonly scope?: Interruption['scope'];
}
/** Synchronous sink. Sink failures reject the run: logging is required. */
export interface ExecutionLogger { log(event: ExecutionEvent): void }
