import type { Agent } from "./types.js";

export function requireText(value: unknown, name: string): asserts value is string {
  if (typeof value !== "string" || !value.trim())
    throw new Error(`${name} must be a non-empty string`);
}

export class AgentRegistry {
  private readonly agents = new Map<string, Agent>();

  register(agent: Agent): void {
    if (!agent || !agent.config) throw new Error("Agent configuration is required");
    for (const key of ["id", "description", "model"] as const)
      requireText(agent.config[key], `Agent ${key}`);
    if (typeof agent.execute !== "function") throw new Error("Agent must implement execute");
    if (this.agents.has(agent.config.id)) throw new Error(`Duplicate agent: ${agent.config.id}`);
    // Capture configuration so caller mutations cannot change registry identity.
    this.agents.set(
      agent.config.id,
      Object.freeze({
        config: Object.freeze({ ...agent.config }),
        execute: agent.execute.bind(agent),
      }),
    );
  }

  get(id: string): Agent {
    const agent = this.agents.get(id);
    if (!agent) throw new Error(`Unknown agent: ${id}`);
    return agent;
  }
}
