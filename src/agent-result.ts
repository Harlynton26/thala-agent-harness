import type { AgentResponse, ExecutionMetadata, TokenUsage } from "./types.js";
function data(value: unknown): Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
    throw new Error("Malformed agent result");
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Object.values(descriptors).some((item) => !("value" in item)))
    throw new Error("Agent result accessors are unsupported");
  return Object.fromEntries(Object.entries(descriptors).map(([key, item]) => [key, item.value]));
}
const integer = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const duration = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;
function allowed(value: object, keys: string[]): void {
  if (Object.keys(value).some((key) => !keys.includes(key)))
    throw new Error("Unsupported agent result field");
}
export function checkedAgentResult(value: unknown): {
  text: string;
  execution?: ExecutionMetadata;
  usage?: TokenUsage;
} {
  if (typeof value === "string") return { text: value };
  const record = data(value);
  allowed(record, ["text", "execution", "usage"]);
  if (
    typeof record.text !== "string" ||
    (record.execution === undefined && record.usage === undefined)
  )
    throw new Error("Agent output must be a string or supported result");
  let usage: TokenUsage | undefined;
  if (record.usage !== undefined) {
    const counts = data(record.usage);
    allowed(counts, [
      "inputTokens",
      "outputTokens",
      "totalTokens",
      "cachedInputTokens",
      "reasoningTokens",
    ]);
    if (!Object.keys(counts).length || !Object.values(counts).every(integer))
      throw new Error("Malformed usage metadata");
    if (
      (counts.cachedInputTokens !== undefined &&
        counts.inputTokens !== undefined &&
        Number(counts.cachedInputTokens) > Number(counts.inputTokens)) ||
      (counts.reasoningTokens !== undefined &&
        counts.outputTokens !== undefined &&
        Number(counts.reasoningTokens) > Number(counts.outputTokens))
    )
      throw new Error("Inconsistent usage metadata");
    usage = Object.freeze(counts) as TokenUsage;
  }
  let execution: ExecutionMetadata | undefined;
  if (record.execution !== undefined) {
    const meta = data(record.execution);
    if (meta.status !== "succeeded" || !duration(meta.durationMs))
      throw new Error("Invalid execution metadata");
    if (meta.kind === "http") {
      allowed(meta, [
        "kind",
        "status",
        "httpStatus",
        "durationMs",
        "requestBytes",
        "responseBytes",
        "retryAfterMs",
        "costUsd",
      ]);
      if (
        !integer(meta.httpStatus) ||
        Number(meta.httpStatus) < 200 ||
        Number(meta.httpStatus) > 299 ||
        !integer(meta.requestBytes) ||
        !integer(meta.responseBytes) ||
        (meta.retryAfterMs !== undefined && !duration(meta.retryAfterMs)) ||
        (meta.costUsd !== undefined && !duration(meta.costUsd))
      )
        throw new Error("Malformed HTTP execution metadata");
    } else if (meta.kind === "subprocess") {
      allowed(meta, [
        "kind",
        "status",
        "stdout",
        "stderr",
        "stdoutBytes",
        "stderrBytes",
        "stdoutTruncated",
        "stderrTruncated",
        "exitCode",
        "exitSignal",
        "durationMs",
        "termination",
        "terminationMode",
        "errorCode",
      ]);
      if (
        typeof meta.stdout !== "string" ||
        typeof meta.stderr !== "string" ||
        !integer(meta.stdoutBytes) ||
        !integer(meta.stderrBytes) ||
        typeof meta.stdoutTruncated !== "boolean" ||
        typeof meta.stderrTruncated !== "boolean" ||
        meta.exitCode !== 0 ||
        meta.exitSignal !== null ||
        !["not_requested", "confirmed", "unconfirmed"].includes(String(meta.termination)) ||
        !["direct-child", "process-group"].includes(String(meta.terminationMode)) ||
        (meta.errorCode !== undefined && typeof meta.errorCode !== "string")
      )
        throw new Error("Malformed process execution metadata");
    } else throw new Error("Unsupported execution kind");
    execution = Object.freeze(meta) as unknown as ExecutionMetadata;
  }
  return Object.freeze({
    text: record.text,
    ...(usage ? { usage } : {}),
    ...(execution ? { execution } : {}),
  }) as AgentResponse;
}
