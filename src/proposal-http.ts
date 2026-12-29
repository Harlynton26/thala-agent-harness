import { HttpResponseError } from "./http-model-adapter.js";
import { strictJson } from "./deterministic.js";
import type { TokenUsage } from "./types.js";
export const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
export function proposalText(value: unknown, usage?: TokenUsage): string {
  if (typeof value !== "string" || !value.trim())
    throw new HttpResponseError("malformed_response", usage);
  let parsed: unknown;
  try {
    parsed = strictJson(value);
  } catch {
    throw new HttpResponseError("malformed_response", usage);
  }
  if (!isRecord(parsed)) throw new HttpResponseError("unexpected_response", usage);
  return value;
}
export function proposalUsage(
  value: unknown,
  mappings: readonly (readonly [string, keyof TokenUsage])[],
): TokenUsage | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw new HttpResponseError("malformed_response");
  const result: Record<string, number> = {};
  for (const [from, to] of mappings)
    if (value[from] !== undefined) {
      if (!Number.isSafeInteger(value[from]) || (value[from] as number) < 0)
        throw new HttpResponseError("malformed_response");
      result[to] = value[from] as number;
    }
  if (
    result.cachedInputTokens !== undefined &&
    result.inputTokens !== undefined &&
    result.cachedInputTokens > result.inputTokens
  )
    throw new HttpResponseError("malformed_response");
  return Object.keys(result).length ? Object.freeze(result) : undefined;
}
