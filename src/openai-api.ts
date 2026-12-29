import { HttpModelAdapter, HttpResponseError } from "./http-model-adapter.js";
import type { GenerationParameters, HttpModelOptions } from "./http-model-adapter.js";
import type { TokenUsage } from "./types.js";

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function tokenUsage(value: unknown): TokenUsage | undefined {
  if (value === undefined || value === null) return undefined;
  if (!record(value)) throw new HttpResponseError("malformed_response");
  const result: Record<string, number> = {};
  const copy = (source: Record<string, unknown>, from: string, to: string): void => {
    if (source[from] === undefined) return;
    if (!Number.isSafeInteger(source[from]) || (source[from] as number) < 0)
      throw new HttpResponseError("malformed_response");
    result[to] = source[from] as number;
  };
  copy(value, "input_tokens", "inputTokens");
  copy(value, "output_tokens", "outputTokens");
  copy(value, "total_tokens", "totalTokens");
  for (const [field, from, to] of [
    ["input_tokens_details", "cached_tokens", "cachedInputTokens"],
    ["output_tokens_details", "reasoning_tokens", "reasoningTokens"],
  ] as const) {
    const details = value[field];
    if (details === undefined || details === null) continue;
    if (!record(details)) throw new HttpResponseError("malformed_response");
    copy(details, from, to);
  }
  if (
    (result.cachedInputTokens !== undefined &&
      result.inputTokens !== undefined &&
      result.cachedInputTokens > result.inputTokens) ||
    (result.reasoningTokens !== undefined &&
      result.outputTokens !== undefined &&
      result.reasoningTokens > result.outputTokens)
  )
    throw new HttpResponseError("malformed_response");
  return Object.keys(result).length ? Object.freeze(result) : undefined;
}

/** REST output array parsing, not the SDK-only output_text convenience property. */
export function normalizeOpenAIResponse(
  payload: unknown,
  parameters: GenerationParameters,
): Readonly<{ text: string; usage?: TokenUsage }> {
  if (!record(payload) || payload.object !== "response")
    throw new HttpResponseError("malformed_response");
  const usage = tokenUsage(payload.usage);
  if (payload.status === "incomplete") throw new HttpResponseError("incomplete", usage);
  if (
    payload.status !== "completed" ||
    (payload.error !== undefined && payload.error !== null) ||
    (payload.incomplete_details !== undefined && payload.incomplete_details !== null)
  )
    throw new HttpResponseError("unexpected_response", usage);
  if (!Array.isArray(payload.output)) throw new HttpResponseError("malformed_response", usage);
  if (usage?.outputTokens !== undefined && usage.outputTokens > parameters.maxOutputTokens)
    throw new HttpResponseError("unexpected_response", usage);
  const parts: string[] = [];
  for (const item of payload.output) {
    if (!record(item) || typeof item.type !== "string")
      throw new HttpResponseError("malformed_response", usage);
    if (item.type === "reasoning") continue; // Never persist or act on reasoning items.
    if (item.type !== "message") throw new HttpResponseError("unexpected_response", usage); // Tool calls fail closed.
    if (item.role !== "assistant" || item.status !== "completed" || !Array.isArray(item.content))
      throw new HttpResponseError("malformed_response", usage);
    for (const content of item.content) {
      if (!record(content)) throw new HttpResponseError("malformed_response", usage);
      if (content.type === "refusal") throw new HttpResponseError("refused", usage);
      if (content.type !== "output_text") throw new HttpResponseError("unexpected_response", usage);
      if (typeof content.text !== "string")
        throw new HttpResponseError("malformed_response", usage);
      parts.push(content.text);
    }
  }
  const text = parts.join("");
  if (!text.length) throw new HttpResponseError("unexpected_response", usage);
  return Object.freeze({ text, ...(usage ? { usage } : {}) });
}

export interface OpenAIOptions extends HttpModelOptions {
  /** API authentication only; CLI sign-in/profile files are never consulted. */
  readonly apiKeyEnvironmentVariable?: string;
}

/** Text-only Responses API; no SDK, tools, saved conversation, or retry loop. */
export class OpenAIAdapter extends HttpModelAdapter {
  constructor(options: OpenAIOptions) {
    super(
      {
        endpoint: "https://api.openai.com/v1/responses",
        authentication: {
          environmentVariable: options.apiKeyEnvironmentVariable ?? "OPENAI_API_KEY",
          headerName: "authorization",
          prefix: "Bearer ",
        },
        encode: (request, parameters) => {
          if (
            typeof request.instruction !== "string" ||
            typeof request.input !== "string" ||
            (request.handoff !== undefined && typeof request.handoff !== "string")
          )
            throw new Error("Invalid model request");
          return {
            model: request.model,
            instructions: request.instruction,
            input: [
              {
                role: "user",
                content: [
                  {
                    type: "input_text",
                    text: JSON.stringify({
                      input: request.input,
                      handoff: request.handoff ?? null,
                    }),
                  },
                ],
              },
            ],
            max_output_tokens: parameters.maxOutputTokens,
            ...(parameters.temperature !== undefined
              ? { temperature: parameters.temperature }
              : {}),
            ...(parameters.topP !== undefined ? { top_p: parameters.topP } : {}),
            stream: false,
            store: false,
            background: false,
            tools: [],
            tool_choice: "none",
            parallel_tool_calls: false,
          };
        },
        decode: normalizeOpenAIResponse,
      },
      options,
    );
  }
}
