import { HttpModelAdapter, HttpResponseError } from "./http-model-adapter.js";
import type { HttpModelOptions, GenerationParameters } from "./http-model-adapter.js";
import type { TokenUsage } from "./types.js";
import { strictJson } from "./deterministic.js";

export const OPENROUTER_FREE_MODEL = "particle-ai/particle-1:free";
export const OPENROUTER_FREE_ENDPOINT = "particle-ai/fp8";
export const OPENROUTER_QUOTE_MAX_AGE_MS = 3_600_000;
const requiredParameters = [
  "max_tokens",
  "response_format",
  "tools",
  "tool_choice",
  "parallel_tool_calls",
];
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const zero = (value: unknown) =>
  value === 0 || (typeof value === "string" && /^0(?:\.0+)?$/.test(value));
function freePrices(value: unknown): asserts value is Record<string, string | number> {
  if (
    !record(value) ||
    !zero(value.prompt) ||
    !zero(value.completion) ||
    Object.values(value).some((item) => !zero(item))
  )
    throw new Error("Confirmed zero pricing required for every advertised fee");
}
export interface OpenRouterFreeQuote {
  readonly model: typeof OPENROUTER_FREE_MODEL;
  readonly endpoint: typeof OPENROUTER_FREE_ENDPOINT;
  readonly checkedAt: string;
  readonly pricing: Readonly<Record<string, string | number>>;
  readonly endpointPricing: Readonly<Record<string, string | number>>;
  readonly supportedParameters: readonly string[];
}
/** Public metadata is a provider quote, not an independent billing guarantee. Host code owns this evidence. */
export function validateOpenRouterFreeQuote(value: unknown, now = Date.now()): OpenRouterFreeQuote {
  if (
    !record(value) ||
    Object.keys(value).some(
      (key) =>
        ![
          "model",
          "endpoint",
          "checkedAt",
          "pricing",
          "endpointPricing",
          "supportedParameters",
        ].includes(key),
    ) ||
    value.model !== OPENROUTER_FREE_MODEL ||
    value.endpoint !== OPENROUTER_FREE_ENDPOINT ||
    typeof value.checkedAt !== "string"
  )
    throw new Error("Unsupported free-model quote");
  const time = Date.parse(value.checkedAt);
  if (!Number.isFinite(time) || time > now || now - time > OPENROUTER_QUOTE_MAX_AGE_MS)
    throw new Error("Fresh zero-price confirmation required");
  freePrices(value.pricing);
  freePrices(value.endpointPricing);
  if (
    !Array.isArray(value.supportedParameters) ||
    value.supportedParameters.length > 64 ||
    value.supportedParameters.some((item) => typeof item !== "string") ||
    !requiredParameters.every((item) => (value.supportedParameters as string[]).includes(item))
  )
    throw new Error("Required text-only parameters unavailable");
  return Object.freeze({
    model: OPENROUTER_FREE_MODEL,
    endpoint: OPENROUTER_FREE_ENDPOINT,
    checkedAt: value.checkedAt,
    pricing: Object.freeze({ ...value.pricing }),
    endpointPricing: Object.freeze({ ...value.endpointPricing }),
    supportedParameters: Object.freeze([...value.supportedParameters] as string[]),
  });
}
export function confirmOpenRouterFreeQuote(
  catalog: unknown,
  endpoints: unknown,
  now = Date.now(),
): OpenRouterFreeQuote {
  if (
    !record(catalog) ||
    !Array.isArray(catalog.data) ||
    !record(endpoints) ||
    !record(endpoints.data) ||
    endpoints.data.id !== OPENROUTER_FREE_MODEL ||
    !Array.isArray(endpoints.data.endpoints)
  )
    throw new Error("Invalid public model metadata");
  const model: unknown = catalog.data.find(
    (item) => record(item) && item.id === OPENROUTER_FREE_MODEL,
  );
  const endpoint: unknown = endpoints.data.endpoints.find(
    (item) => record(item) && item.tag === OPENROUTER_FREE_ENDPOINT,
  );
  if (
    !record(model) ||
    !record(model.architecture) ||
    !Array.isArray(model.architecture.input_modalities) ||
    !model.architecture.input_modalities.includes("text") ||
    JSON.stringify(model.architecture.output_modalities) !== '["text"]' ||
    !record(endpoint) ||
    endpoint.model_id !== OPENROUTER_FREE_MODEL ||
    endpoint.status !== 0 ||
    !record(endpoint.supports_tool_choice) ||
    endpoint.supports_tool_choice.none !== true
  )
    throw new Error("Selected free text endpoint is unavailable");
  return validateOpenRouterFreeQuote(
    {
      model: OPENROUTER_FREE_MODEL,
      endpoint: OPENROUTER_FREE_ENDPOINT,
      checkedAt: new Date(now).toISOString(),
      pricing: model.pricing,
      endpointPricing: endpoint.pricing,
      supportedParameters: endpoint.supported_parameters,
    },
    now,
  );
}
function usage(value: unknown): TokenUsage | undefined {
  if (!record(value)) throw new HttpResponseError("malformed_response");
  const result: Record<string, number> = {};
  for (const [from, to] of [
    ["prompt_tokens", "inputTokens"],
    ["completion_tokens", "outputTokens"],
    ["total_tokens", "totalTokens"],
  ] as const) {
    if (value[from] !== undefined) {
      if (!Number.isSafeInteger(value[from]) || (value[from] as number) < 0)
        throw new HttpResponseError("malformed_response");
      result[to] = value[from] as number;
    }
  }
  for (const [field, key, to] of [
    ["prompt_tokens_details", "cached_tokens", "cachedInputTokens"],
    ["completion_tokens_details", "reasoning_tokens", "reasoningTokens"],
  ] as const) {
    const details = value[field];
    if (details === undefined || details === null) continue;
    if (!record(details)) throw new HttpResponseError("malformed_response");
    if (details[key] !== undefined) {
      if (!Number.isSafeInteger(details[key]) || (details[key] as number) < 0)
        throw new HttpResponseError("malformed_response");
      result[to] = details[key] as number;
    }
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
export function normalizeOpenRouterResponse(
  payload: unknown,
  parameters: GenerationParameters,
): Readonly<{ text: string; usage?: TokenUsage; costUsd: number }> {
  if (
    !record(payload) ||
    payload.object !== "chat.completion" ||
    ![OPENROUTER_FREE_MODEL, OPENROUTER_FREE_MODEL.replace(/:free$/, "")].includes(
      String(payload.model),
    ) ||
    payload.error != null ||
    !Array.isArray(payload.choices) ||
    payload.choices.length !== 1
  )
    throw new HttpResponseError("unexpected_response");
  const tokens = usage(payload.usage);
  const cost = record(payload.usage) ? payload.usage.cost : undefined;
  if (cost !== 0)
    throw new HttpResponseError(
      "unexpected_response",
      tokens,
      typeof cost === "number" && Number.isFinite(cost) && cost >= 0 ? cost : undefined,
    );
  if (record(payload.usage) && payload.usage.cost_details != null) {
    const details = payload.usage.cost_details;
    if (
      !record(details) ||
      Object.entries(details).some(
        ([key, value]) => key.includes("cost") && value !== null && value !== 0,
      )
    )
      throw new HttpResponseError("unexpected_response", tokens, 0);
  }
  if (tokens?.outputTokens !== undefined && tokens.outputTokens > parameters.maxOutputTokens)
    throw new HttpResponseError("unexpected_response", tokens, 0);
  const choice: unknown = payload.choices[0];
  if (!record(choice)) throw new HttpResponseError("malformed_response", tokens, 0);
  if (choice.finish_reason === "length") throw new HttpResponseError("incomplete", tokens, 0);
  if (
    choice.finish_reason !== "stop" ||
    !record(choice.message) ||
    choice.message.role !== "assistant" ||
    choice.message.function_call != null ||
    choice.message.refusal != null ||
    (choice.message.tool_calls !== undefined &&
      (!Array.isArray(choice.message.tool_calls) || choice.message.tool_calls.length !== 0)) ||
    typeof choice.message.content !== "string" ||
    !choice.message.content.trim()
  )
    throw new HttpResponseError("unexpected_response", tokens, 0);
  let object: unknown;
  try {
    object = strictJson(choice.message.content);
  } catch {
    throw new HttpResponseError("malformed_response", tokens, 0);
  }
  if (!record(object)) throw new HttpResponseError("unexpected_response", tokens, 0);
  return { text: choice.message.content, ...(tokens ? { usage: tokens } : {}), costUsd: 0 };
}
export interface OpenRouterOptions extends HttpModelOptions {
  readonly freeQuote: OpenRouterFreeQuote;
}
/** One fixed free text model. No tools, plugins, paid/model/provider fallback, redirects or retry loop. */
export class OpenRouterAdapter extends HttpModelAdapter {
  constructor(options: OpenRouterOptions) {
    const quote = validateOpenRouterFreeQuote(options.freeQuote);
    super(
      {
        endpoint: "https://openrouter.ai/api/v1/chat/completions",
        authentication: {
          environmentVariable: "OPENROUTER_API_KEY",
          headerName: "authorization",
          prefix: "Bearer ",
        },
        encode: (request, parameters) => {
          validateOpenRouterFreeQuote(quote);
          if (
            request.model !== quote.model ||
            typeof request.instruction !== "string" ||
            typeof request.input !== "string" ||
            (request.handoff !== undefined && typeof request.handoff !== "string")
          )
            throw new Error("Fixed free text model required");
          return {
            model: quote.model,
            messages: [
              { role: "system", content: request.instruction },
              {
                role: "user",
                content: JSON.stringify({ input: request.input, handoff: request.handoff ?? null }),
              },
            ],
            max_tokens: parameters.maxOutputTokens,
            ...(parameters.temperature === undefined
              ? {}
              : { temperature: parameters.temperature }),
            ...(parameters.topP === undefined ? {} : { top_p: parameters.topP }),
            stream: false,
            tools: [],
            tool_choice: "none",
            parallel_tool_calls: false,
            plugins: [],
            response_format: { type: "json_object" },
            provider: {
              only: [quote.endpoint],
              order: [quote.endpoint],
              allow_fallbacks: false,
              require_parameters: true,
              max_price: { prompt: 0, completion: 0, request: 0, image: 0 },
            },
          };
        },
        decode: normalizeOpenRouterResponse,
      },
      options,
    );
  }
}
