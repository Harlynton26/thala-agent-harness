import { HttpModelAdapter, HttpResponseError } from "./http-model-adapter.js";
import type { GenerationParameters, HttpModelOptions } from "./http-model-adapter.js";
import { isRecord, proposalText, proposalUsage } from "./proposal-http.js";
export const OLLAMA_ORIGIN = "http://127.0.0.1:11434";
export function normalizeOllamaResponse(payload: unknown, p: GenerationParameters) {
  if (
    !isRecord(payload) ||
    payload.error != null ||
    payload.tool_calls != null ||
    payload.message != null
  )
    throw new HttpResponseError("unexpected_response");
  const usage = proposalUsage(payload, [
    ["prompt_eval_count", "inputTokens"],
    ["eval_count", "outputTokens"],
    ["prompt_eval_cached_count", "cachedInputTokens"],
  ]);
  if (payload.done !== true || payload.done_reason === "length")
    throw new HttpResponseError("incomplete", usage);
  if (
    payload.done_reason !== "stop" ||
    (usage?.outputTokens !== undefined && usage.outputTokens > p.maxOutputTokens) ||
    (payload.thinking !== undefined &&
      (typeof payload.thinking !== "string" || payload.thinking.length > 0))
  )
    throw new HttpResponseError("unexpected_response", usage);
  return { text: proposalText(payload.response, usage), ...(usage ? { usage } : {}) };
}
export interface OllamaOptions extends HttpModelOptions {
  readonly approvedOrigin: string;
  readonly approvedModels: readonly string[];
  readonly localModelsReviewed: boolean;
}
export class OllamaAdapter extends HttpModelAdapter {
  constructor(options: OllamaOptions) {
    if (
      options.approvedOrigin !== OLLAMA_ORIGIN ||
      options.localModelsReviewed !== true ||
      !Array.isArray(options.approvedModels) ||
      options.approvedModels.length !== 1 ||
      options.approvedModels.some(
        (m) =>
          typeof m !== "string" ||
          !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(m) ||
          /:cloud$/i.test(m),
      )
    )
      throw new Error("Ollama requires the fixed approved local origin and reviewed local models");
    const models = [...options.approvedModels];
    super(
      {
        endpoint: OLLAMA_ORIGIN + "/api/generate",
        authentication: null,
        encode(request, p) {
          if (
            !models.includes(request.model) ||
            typeof request.instruction !== "string" ||
            typeof request.input !== "string" ||
            (request.handoff !== undefined && typeof request.handoff !== "string")
          )
            throw new Error("Unapproved Ollama model");
          return {
            model: request.model,
            system: request.instruction,
            prompt: JSON.stringify({ input: request.input, handoff: request.handoff ?? null }),
            format: "json",
            stream: false,
            think: false,
            keep_alive: 0,
            options: {
              num_predict: p.maxOutputTokens,
              ...(p.temperature === undefined ? {} : { temperature: p.temperature }),
              ...(p.topP === undefined ? {} : { top_p: p.topP }),
            },
          };
        },
        decode(payload, p) {
          if (
            !isRecord(payload) ||
            typeof payload.model !== "string" ||
            !models.includes(payload.model)
          )
            throw new HttpResponseError("unexpected_response");
          return normalizeOllamaResponse(payload, p);
        },
      },
      options,
    );
  }
}
