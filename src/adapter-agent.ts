import type { Agent, AgentConfig, AgentResponse, ExecutionContext, ModelAdapter, ProcessExecution, TaskSpec } from './types.js';

/** Carries bounded diagnostics without putting child output or command lines in the error message. */
export class AgentExecutionError extends Error {
  constructor(message: string, readonly execution: ProcessExecution) { super(message); this.name = 'AgentExecutionError'; }
}

/** Provider-neutral bridge: CLI and future API adapters share the existing model contract. */
export class AdapterAgent implements Agent {
  readonly config: AgentConfig;
  constructor(config: AgentConfig, private readonly adapter: ModelAdapter) { this.config = Object.freeze({ ...config }); }

  async execute(task: TaskSpec, handoff: string | undefined, { signal }: ExecutionContext): Promise<string | AgentResponse> {
    signal.throwIfAborted();
    const response = await this.adapter.generate({ model: this.config.model, instruction: task.instruction, input: task.input, handoff, signal });
    signal.throwIfAborted();
    if (!response || typeof response.text !== 'string') throw new Error('Adapter must return text');
    return response.execution === undefined ? response.text : Object.freeze({ text: response.text, execution: response.execution });
  }
}
