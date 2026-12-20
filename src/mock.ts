import type { Agent, AgentConfig, ModelAdapter, ModelRequest, ModelResponse, TaskSpec } from './types.js';

/** Deterministic, offline adapter. No network access or credentials. */
export class MockModelAdapter implements ModelAdapter {
  async generate(request: ModelRequest): Promise<ModelResponse> {
    return { text: `[${request.model}] ${request.instruction}: ${request.input}${request.handoff === undefined ? '' : `\nHandoff: ${request.handoff}`}` };
  }
}

export class MockAgent implements Agent {
  readonly config: AgentConfig;
  constructor(config: AgentConfig, private readonly adapter: ModelAdapter) {
    this.config = Object.freeze({ ...config });
  }
  async execute(task: TaskSpec, handoff: string | undefined): Promise<string> {
    const response = await this.adapter.generate({ model: this.config.model, instruction: task.instruction, input: task.input, handoff });
    return response.text;
  }
}
