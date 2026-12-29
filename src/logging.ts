import type { ExecutionEvent, ExecutionLogger } from "./types.js";

/** Emits one JSON object per line; prompts, outputs, and errors are excluded. */
export class JsonLineLogger implements ExecutionLogger {
  constructor(private readonly write: (line: string) => void) {}
  log(event: ExecutionEvent): void {
    this.write(`${JSON.stringify(event)}\n`);
  }
}

export class MemoryLogger implements ExecutionLogger {
  readonly events: ExecutionEvent[] = [];
  log(event: ExecutionEvent): void {
    this.events.push(Object.freeze({ ...event }));
  }
}
