import { HttpModelAdapter, HttpResponseError } from "./http-model-adapter.js";
import type { GenerationParameters, HttpModelOptions } from "./http-model-adapter.js";
import { isRecord, proposalText, proposalUsage } from "./proposal-http.js";
export function normalizeGeminiResponse(payload: unknown, parameters: GenerationParameters) {
  if (
    !isRecord(payload) ||
    payload.error != null ||
    !Array.isArray(payload.candidates) ||
    payload.candidates.length !== 1 ||
    (isRecord(payload.promptFeedback) && payload.promptFeedback.blockReason)
  )
    throw new HttpResponseError("unexpected_response");
  let usage = proposalUsage(payload.usageMetadata, [
    ["promptTokenCount", "inputTokens"],
    ["candidatesTokenCount", "outputTokens"],
    ["thoughtsTokenCount", "reasoningTokens"],
    ["totalTokenCount", "totalTokens"],
    ["cachedContentTokenCount", "cachedInputTokens"],
  ]);
  if (usage?.reasoningTokens !== undefined)
    usage = {
      ...usage,
      ...(usage.outputTokens === undefined
        ? {}
        : { outputTokens: usage.outputTokens + usage.reasoningTokens }),
    };
  if (
    (usage?.outputTokens !== undefined && usage.outputTokens > parameters.maxOutputTokens) ||
    (usage?.reasoningTokens !== undefined && usage.reasoningTokens > parameters.maxOutputTokens)
  )
    throw new HttpResponseError("unexpected_response", usage);
  const candidate: unknown = payload.candidates[0];
  if (!isRecord(candidate)) throw new HttpResponseError("malformed_response", usage);
  if (candidate.finishReason === "MAX_TOKENS" || candidate.finishReason === "CONTINUATION")
    throw new HttpResponseError("incomplete", usage);
  if (
    candidate.finishReason !== "STOP" ||
    !isRecord(candidate.content) ||
    candidate.content.role !== "model" ||
    !Array.isArray(candidate.content.parts)
  )
    throw new HttpResponseError("unexpected_response", usage);
  const parts: string[] = [];
  for (const part of candidate.content.parts) {
    if (
      !isRecord(part) ||
      Object.keys(part).some((k) => !["text", "thought", "thoughtSignature"].includes(k)) ||
      typeof part.text !== "string" ||
      (part.thought !== undefined && typeof part.thought !== "boolean")
    )
      throw new HttpResponseError("unexpected_response", usage);
    if (part.thought !== true) parts.push(part.text);
  }
  return { text: proposalText(parts.join(""), usage), ...(usage ? { usage } : {}) };
}
export interface GeminiOptions extends HttpModelOptions {
  readonly model: string;
}
export class GeminiAdapter extends HttpModelAdapter {
  constructor(options: GeminiOptions) {
    const model = options.model;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(model))
      throw new Error("Explicit Gemini model ID required");
    super(
      {
        endpoint: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        authentication: {
          environmentVariable: "GEMINI_API_KEY",
          headerName: "x-goog-api-key",
          prefix: "",
        },
        encode(request, p) {
          if (
            request.model !== model ||
            typeof request.instruction !== "string" ||
            typeof request.input !== "string" ||
            (request.handoff !== undefined && typeof request.handoff !== "string")
          )
            throw new Error("Invalid Gemini request");
          return {
            systemInstruction: { parts: [{ text: request.instruction }] },
            contents: [
              {
                role: "user",
                parts: [
                  {
                    text: JSON.stringify({
                      input: request.input,
                      handoff: request.handoff ?? null,
                    }),
                  },
                ],
              },
            ],
            tools: [],
            generationConfig: {
              candidateCount: 1,
              responseMimeType: "application/json",
              maxOutputTokens: p.maxOutputTokens,
              ...(p.temperature === undefined ? {} : { temperature: p.temperature }),
              ...(p.topP === undefined ? {} : { topP: p.topP }),
            },
          };
        },
        decode: normalizeGeminiResponse,
      },
      options,
    );
  }
}
