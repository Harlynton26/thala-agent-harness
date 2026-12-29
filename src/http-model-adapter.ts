import { performance } from "node:perf_hooks";
import { AgentExecutionError } from "./adapter-agent.js";
import { ExecutionControl, validateTimeout } from "./execution-control.js";
import { FetchHttpTransport } from "./http-transport.js";
import type { HttpResponse, HttpTransport } from "./http-transport.js";
import type {
  HttpExecution,
  ModelAdapter,
  ModelRequest,
  ModelResponse,
  TokenUsage,
} from "./types.js";

export interface GenerationParameters {
  readonly maxOutputTokens: number;
  readonly temperature?: number;
  readonly topP?: number;
}

export interface HttpModelProtocol {
  readonly endpoint: string;
  readonly authentication: Readonly<{
    environmentVariable: string;
    headerName: string;
    prefix: string;
  }> | null;
  encode(request: ModelRequest, parameters: GenerationParameters): unknown;
  decode(
    payload: unknown,
    parameters: GenerationParameters,
  ): Readonly<{ text: string; usage?: TokenUsage; costUsd?: number }>;
}

export interface HttpModelOptions {
  readonly transport?: HttpTransport;
  readonly allowLiveRequests?: boolean;
  readonly generation: GenerationParameters;
  readonly timeoutMs?: number;
  readonly maxRequestBytes?: number;
  readonly maxResponseBytes?: number;
}

/** Safe protocol failure: arbitrary provider error bodies never enter Error.message. */
export class HttpResponseError extends Error {
  constructor(
    readonly status: "malformed_response" | "unexpected_response" | "incomplete" | "refused",
    readonly usage?: TokenUsage,
    readonly costUsd?: number,
  ) {
    super(`HTTP model response rejected: ${status}`);
  }
}

function limit(value: number | undefined, fallback: number): number {
  const result = value ?? fallback;
  if (!Number.isInteger(result) || result < 1 || result > 16_777_216)
    throw new Error("HTTP byte limits must be integers from 1 to 16777216");
  return result;
}

function cancel(response: HttpResponse | undefined): void {
  try {
    const cleanup: unknown = response?.cancel();
    if (cleanup && typeof (cleanup as PromiseLike<unknown>).then === "function")
      void Promise.resolve(cleanup).catch(() => {});
  } catch {
    /* Cleanup is best effort for an injected transport. */
  }
}

/** Credentials are read per authorized request, never cached in configuration or diagnostics. */
export class HttpModelAdapter implements ModelAdapter {
  private readonly protocol: HttpModelProtocol;
  private readonly transport: HttpTransport;
  private readonly enabled: boolean;
  private readonly parameters: GenerationParameters;
  private readonly timeoutMs: number;
  private readonly requestLimit: number;
  private readonly responseLimit: number;

  constructor(protocol: HttpModelProtocol, options: HttpModelOptions) {
    const url = new URL(protocol.endpoint);
    const localOllama =
      protocol.endpoint === "http://127.0.0.1:11434/api/generate" &&
      protocol.authentication === null;
    if (
      (!localOllama && url.protocol !== "https:") ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new Error(
        "HTTP model endpoint must be HTTPS, or the fixed local Ollama endpoint, without credentials, query, or fragment",
      );
    const auth = protocol.authentication;
    if (
      auth === null
        ? !localOllama
        : !/^[A-Za-z_][A-Za-z0-9_]*$/.test(auth.environmentVariable) ||
          !/^[A-Za-z][A-Za-z0-9-]*$/.test(auth.headerName) ||
          /[\r\n]/.test(auth.prefix)
    )
      throw new Error("Invalid HTTP authentication configuration");
    const parameters = options.generation;
    if (
      !parameters ||
      !Number.isSafeInteger(parameters.maxOutputTokens) ||
      parameters.maxOutputTokens < 1 ||
      parameters.maxOutputTokens > 1_000_000
    )
      throw new Error("An explicit positive maxOutputTokens limit up to 1000000 is required");
    if (
      parameters.temperature !== undefined &&
      (!Number.isFinite(parameters.temperature) ||
        parameters.temperature < 0 ||
        parameters.temperature > 2)
    )
      throw new Error("temperature must be from 0 to 2");
    if (
      parameters.topP !== undefined &&
      (!Number.isFinite(parameters.topP) || parameters.topP < 0 || parameters.topP > 1)
    )
      throw new Error("topP must be from 0 to 1");
    validateTimeout(options.timeoutMs, "HTTP timeoutMs");
    this.protocol = Object.freeze({
      endpoint: url.href,
      authentication: auth === null ? null : Object.freeze({ ...auth }),
      encode: protocol.encode.bind(protocol),
      decode: protocol.decode.bind(protocol),
    });
    this.parameters = Object.freeze({
      maxOutputTokens: parameters.maxOutputTokens,
      ...(parameters.temperature !== undefined ? { temperature: parameters.temperature } : {}),
      ...(parameters.topP !== undefined ? { topP: parameters.topP } : {}),
    });
    this.transport = options.transport ?? new FetchHttpTransport();
    if (
      !["live", "offline"].includes(this.transport.mode) ||
      typeof this.transport.send !== "function"
    )
      throw new Error("HTTP transport must explicitly declare live or offline mode");
    this.enabled = options.allowLiveRequests === true;
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.requestLimit = limit(options.maxRequestBytes, 65_536);
    this.responseLimit = limit(options.maxResponseBytes, 262_144);
  }

  async generate(request: ModelRequest): Promise<ModelResponse> {
    const started = performance.now();
    const control = new ExecutionControl(
      { ...(request.signal ? { signal: request.signal } : {}), timeoutMs: this.timeoutMs },
      "http",
    );
    let response: HttpResponse | undefined;
    let requestBytes = 0;
    let responseBytes = 0;
    let retryAfterMs: number | undefined;
    let credentialUsed: string | undefined;
    let reportedCost: number | undefined;
    const execution = (status: HttpExecution["status"]): HttpExecution =>
      Object.freeze({
        kind: "http",
        status,
        httpStatus:
          response &&
          Number.isInteger(response.status) &&
          response.status >= 100 &&
          response.status <= 599
            ? response.status
            : null,
        durationMs: Math.max(0, performance.now() - started),
        requestBytes,
        responseBytes,
        ...(reportedCost === undefined ? {} : { costUsd: reportedCost }),
        ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
      });
    const fail: (status: HttpExecution["status"], usage?: TokenUsage) => never = (
      status,
      usage,
    ) => {
      throw new AgentExecutionError(
        `HTTP model execution failed: ${status}`,
        execution(status),
        usage,
      );
    };
    try {
      control.throwIfStopped();
      if (this.transport.mode === "live" && !this.enabled) fail("not_authorized");
      if (
        typeof request.model !== "string" ||
        !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,255}$/.test(request.model)
      )
        throw new Error("An explicit model identifier is required");
      const body = JSON.stringify(this.protocol.encode(request, this.parameters));
      if (typeof body !== "string") throw new Error("HTTP protocol did not encode a request");
      requestBytes = Buffer.byteLength(body);
      if (requestBytes > this.requestLimit) fail("request_limit");
      const headers: Record<string, string> = {
        "content-type": "application/json",
        accept: "application/json",
      };
      if (this.transport.mode === "live" && this.protocol.authentication !== null) {
        const credential = process.env[this.protocol.authentication.environmentVariable];
        if (
          !credential ||
          !credential.trim() ||
          credential.length > 8192 ||
          /[\r\n]/.test(credential)
        )
          fail("missing_credentials");
        credentialUsed = credential;
        headers[this.protocol.authentication.headerName.toLowerCase()] =
          this.protocol.authentication.prefix + credential;
      }
      try {
        response = await control.wait(() =>
          this.transport
            .send({
              url: this.protocol.endpoint,
              method: "POST",
              headers: Object.freeze(headers),
              body,
              signal: control.signal,
            })
            .then((reply) => {
              if (control.check()) {
                cancel(reply);
                control.throwIfStopped();
              }
              return reply;
            }),
        );
      } catch {
        control.throwIfStopped();
        fail("network_error");
      }
      if (
        !response ||
        !Number.isInteger(response.status) ||
        response.status < 100 ||
        response.status > 599 ||
        !response.headers ||
        typeof response.body?.[Symbol.asyncIterator] !== "function" ||
        typeof response.cancel !== "function"
      )
        fail("malformed_response");
      const header = (name: string): string | undefined =>
        Object.entries(response!.headers).find(([key]) => key.toLowerCase() === name)?.[1];
      if (response.status < 200 || response.status >= 300) {
        const retry = header("retry-after");
        if (typeof retry === "string" && /^\d{1,5}$/.test(retry) && Number(retry) <= 86400)
          retryAfterMs = Number(retry) * 1000;
        fail(
          response.status === 401
            ? "unauthorized"
            : response.status === 403
              ? "forbidden"
              : response.status === 429
                ? "rate_limited"
                : "http_error",
        );
      }
      const contentType = header("content-type");
      if (typeof contentType !== "string" || !/^application\/json(?:\s*;|$)/i.test(contentType))
        fail("unexpected_response");
      const length = header("content-length");
      if (typeof length === "string" && /^\d+$/.test(length) && Number(length) > this.responseLimit)
        fail("response_limit");
      const chunks: Buffer[] = [];
      const iterator = response.body[Symbol.asyncIterator]();
      while (true) {
        let next: IteratorResult<Uint8Array>;
        try {
          next = await control.wait(() => iterator.next());
        } catch {
          control.throwIfStopped();
          fail("network_error");
        }
        if (next.done) break;
        if (!(next.value instanceof Uint8Array)) fail("malformed_response");
        responseBytes += next.value.byteLength;
        if (responseBytes > this.responseLimit) fail("response_limit");
        chunks.push(Buffer.from(next.value));
      }
      let payload: unknown;
      try {
        payload = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
        );
      } catch {
        fail("malformed_response");
      }
      let normalized: ReturnType<HttpModelProtocol["decode"]>;
      try {
        normalized = this.protocol.decode(payload, this.parameters);
      } catch (error) {
        if (error instanceof HttpResponseError) {
          if (error.costUsd !== undefined && Number.isFinite(error.costUsd) && error.costUsd >= 0)
            reportedCost = error.costUsd;
          fail(error.status, error.usage);
        }
        fail("malformed_response");
      }
      if (!normalized || typeof normalized.text !== "string") fail("malformed_response");
      if (normalized.costUsd !== undefined) {
        if (!Number.isFinite(normalized.costUsd) || normalized.costUsd < 0)
          fail("malformed_response");
        reportedCost = normalized.costUsd;
      }
      if (credentialUsed && normalized.text.includes(credentialUsed)) fail("unexpected_response");
      control.throwIfStopped();
      return Object.freeze({
        text: normalized.text,
        execution: execution("succeeded"),
        ...(normalized.usage ? { usage: normalized.usage } : {}),
      });
    } catch (error) {
      const stop = control.check();
      if (stop) fail(stop.status);
      if (error instanceof AgentExecutionError) throw error;
      // Configuration/transport/provider exception strings can contain secrets. Never forward them.
      fail("malformed_response");
    } finally {
      cancel(response);
      control.dispose();
    }
  }
}
