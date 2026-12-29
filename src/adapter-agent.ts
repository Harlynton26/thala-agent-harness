import type {
  Agent,
  AgentConfig,
  AgentResponse,
  ExecutionContext,
  ExecutionMetadata,
  ModelAdapter,
  TaskSpec,
  TokenUsage,
} from "./types.js";

/** Carries safe execution diagnostics without request bodies, credentials, or child output in messages. */
export class AgentExecutionError extends Error {
  constructor(
    message: string,
    readonly execution: ExecutionMetadata,
    readonly usage?: TokenUsage,
  ) {
    super(message);
    this.name = "AgentExecutionError";
  }
}

/** Provider-neutral bridge: CLI and future API adapters share the existing model contract. */
export class AdapterAgent implements Agent {
  readonly config: AgentConfig;
  constructor(
    config: AgentConfig,
    private readonly adapter: ModelAdapter,
  ) {
    this.config = Object.freeze({ ...config });
  }

  async execute(
    task: TaskSpec,
    handoff: string | undefined,
    { signal }: ExecutionContext,
  ): Promise<string | AgentResponse> {
    signal.throwIfAborted();
    const response = await this.adapter.generate({
      model: this.config.model,
      instruction: task.instruction,
      input: task.input,
      handoff,
      signal,
    });
    signal.throwIfAborted();
    if (!response || typeof response.text !== "string") throw new Error("Adapter must return text");
    if (response.execution)
      return Object.freeze({
        text: response.text,
        execution: response.execution,
        ...(response.usage ? { usage: response.usage } : {}),
      });
    return response.usage
      ? Object.freeze({ text: response.text, usage: response.usage })
      : response.text;
  }
}
