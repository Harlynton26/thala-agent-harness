import { AgentExecutionError } from "./adapter-agent.js";
import { SubprocessExecutor } from "./subprocess.js";
import type { ModelAdapter, ModelRequest, ModelResponse } from "./types.js";

/** Trusted application code; generated text never selects an executable or working directory. */
export interface CliProtocol {
  readonly operation: "read-only";
  encode(request: ModelRequest): Readonly<{ args: readonly string[]; stdin: string }>;
  decode(stdout: string): string;
}

export class CliModelAdapter implements ModelAdapter {
  private readonly protocol: CliProtocol;
  constructor(
    private readonly executor: SubprocessExecutor,
    protocol: CliProtocol,
  ) {
    if (
      protocol.operation !== "read-only" ||
      typeof protocol.encode !== "function" ||
      typeof protocol.decode !== "function"
    )
      throw new Error("A read-only CLI protocol is required");
    this.protocol = Object.freeze({
      operation: "read-only",
      encode: protocol.encode.bind(protocol),
      decode: protocol.decode.bind(protocol),
    });
  }

  async generate(request: ModelRequest): Promise<ModelResponse> {
    request.signal?.throwIfAborted();
    const invocation = this.protocol.encode(request);
    const execution = await this.executor.execute({
      ...invocation,
      ...(request.signal ? { signal: request.signal } : {}),
    });
    if (execution.status !== "succeeded")
      throw new AgentExecutionError(`CLI execution failed: ${execution.status}`, execution);
    request.signal?.throwIfAborted();
    let text: string;
    try {
      text = this.protocol.decode(execution.stdout);
      if (typeof text !== "string") throw new Error("Invalid text");
    } catch {
      // Never echo untrusted output, error strings, command lines, or environment values.
      throw new AgentExecutionError("CLI output did not match the expected protocol", execution);
    }
    return Object.freeze({ text, execution });
  }
}
