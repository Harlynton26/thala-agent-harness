import { isAbsolute, join } from "node:path";
import { lstat, open, realpath } from "node:fs/promises";
import {
  OpenAIAdapter,
  OpenRouterAdapter,
  GeminiAdapter,
  OllamaAdapter,
  OLLAMA_ORIGIN,
  OPENROUTER_FREE_MODEL,
  validateOpenRouterFreeQuote,
} from "../../dist/src/index.js";
import { strictJson } from "../../dist/src/deterministic.js";
import type {
  DevelopmentHost,
  DevelopmentConnection,
  FunctionalPreset,
} from "./development-contracts.js";
const id = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z][a-z0-9-]{0,47}$/.test(value);
export function fields(
  value: unknown,
  allowed: string[],
): asserts value is Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
    Object.values(Object.getOwnPropertyDescriptors(value)).some((item) => !("value" in item)) ||
    Object.keys(value).some((key) => !allowed.includes(key))
  )
    throw new Error("Unsupported development fields");
}
export function integer(value: unknown, min: number, max: number): asserts value is number {
  if (!Number.isSafeInteger(value) || (value as number) < min || (value as number) > max)
    throw new Error("Invalid development limit");
}
export function validateDevelopmentHost(host: DevelopmentHost): DevelopmentHost {
  if (
    !Array.isArray(host.connections) ||
    host.connections.length > 6 ||
    !Array.isArray(host.checks) ||
    host.checks.length > 8
  )
    throw new Error("Invalid host catalog");
  const seen = new Set<string>();
  for (const connection of host.connections) {
    if (
      !id(connection.id) ||
      seen.has(connection.id) ||
      !id(connection.provider) ||
      connection.provider === "codex-cli" ||
      (connection.mode !== undefined && !["offline", "live"].includes(connection.mode)) ||
      (connection.mode === "offline" && connection.provider !== "offline-fixture") ||
      typeof connection.create !== "function" ||
      !Array.isArray(connection.models) ||
      !connection.models.length ||
      connection.models.length > 8 ||
      connection.models.some(
        (model) => typeof model !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,63}$/.test(model),
      )
    )
      throw new Error("Invalid host connection");
    integer(connection.maxOutputTokens, 1, 16384);
    seen.add(connection.id);
  }
  seen.clear();
  for (const check of host.checks) {
    fields(check, [
      "id",
      "name",
      "executable",
      "args",
      "timeoutMs",
      "expectedStdout",
      "reviewPaths",
      "acceptance",
    ]);
    if (
      !id(check.id) ||
      seen.has(check.id) ||
      typeof check.name !== "string" ||
      !check.name ||
      check.name.length > 80 ||
      !isAbsolute(check.executable) ||
      !Array.isArray(check.args) ||
      check.args.length > 32 ||
      check.args.some(
        (arg) => typeof arg !== "string" || arg.includes("\0") || arg.length > 4096,
      ) ||
      !Array.isArray(check.reviewPaths) ||
      !check.reviewPaths.length ||
      check.reviewPaths.length > 8 ||
      check.reviewPaths.some((path) => typeof path !== "string" || path.length > 2048) ||
      typeof check.expectedStdout !== "string" ||
      Buffer.byteLength(check.expectedStdout) > 4096
    )
      throw new Error("Invalid host check");
    integer(check.timeoutMs, 1, 120000);
    if (check.acceptance !== undefined) {
      if (
        !Array.isArray(check.acceptance) ||
        !check.acceptance.length ||
        check.acceptance.length > 8
      )
        throw new Error("Independent acceptance criteria required");
      const ids = new Set<string>();
      for (const criterion of check.acceptance) {
        fields(criterion, ["id", "path", "expected", "referenceId"]);
        if (
          !id(criterion.id) ||
          ids.has(criterion.id) ||
          typeof criterion.path !== "string" ||
          !criterion.path ||
          criterion.path.length > 2048 ||
          isAbsolute(criterion.path) ||
          criterion.path.split(/[\\/]/).some((part) => !part || part === "." || part === "..") ||
          typeof criterion.expected !== "string" ||
          Buffer.byteLength(criterion.expected) > 65536 ||
          typeof criterion.referenceId !== "string" ||
          !criterion.referenceId ||
          criterion.referenceId.length > 128
        )
          throw new Error("Invalid independent criterion");
        ids.add(criterion.id);
      }
    }
    seen.add(check.id);
  }
  return {
    connections: host.connections.map((item) => ({ ...item, models: [...item.models] })),
    checks: structuredClone(host.checks),
  };
}
/** Missing host policy enables no live connections and no project-code execution. */
export async function loadDevelopmentHost(repository: string): Promise<DevelopmentHost> {
  const path = join(repository, ".state", "development-host.json");
  let data: Record<string, unknown>;
  try {
    const parent = await lstat(join(repository, ".state"));
    if (
      !parent.isDirectory() ||
      parent.isSymbolicLink() ||
      (process.platform === "win32"
        ? (await realpath(join(repository, ".state"))).toLowerCase()
        : await realpath(join(repository, ".state"))) !==
        (process.platform === "win32"
          ? join(repository, ".state").toLowerCase()
          : join(repository, ".state"))
    )
      throw new Error("Invalid host policy directory");
    const stat = await lstat(path);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > 16384)
      throw new Error("Invalid development host policy");
    const handle = await open(path, "r");
    try {
      const opened = await handle.stat();
      if (!opened.isFile() || opened.ino !== stat.ino || opened.dev !== stat.dev)
        throw new Error("Host policy changed");
      const bytes = Buffer.alloc(16385);
      let count = 0;
      while (count < bytes.length) {
        const next = await handle.read(bytes, count, bytes.length - count, count);
        if (!next.bytesRead) break;
        count += next.bytesRead;
      }
      if (count > 16384) throw new Error("Host policy size limit");
      data = strictJson(
        new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, count)),
      ) as Record<string, unknown>;
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT")
      return { connections: [], checks: [] };
    throw error;
  }
  fields(data, ["connections", "checks"]);
  if (!Array.isArray(data.connections) || !Array.isArray(data.checks))
    throw new Error("Invalid host policy");
  const connections: DevelopmentConnection[] = data.connections.map((raw) => {
    fields(raw, [
      "id",
      "provider",
      "models",
      "maxOutputTokens",
      "executable",
      "prefixArgs",
      "workingDirectory",
      "apiKeyEnvironmentVariable",
      "freeQuote",
      "approvedOrigin",
      "localModelsReviewed",
    ]);
    if (
      !id(raw.id) ||
      !["codex-cli", "openai-api", "openrouter-api", "gemini-api", "ollama-api"].includes(
        String(raw.provider),
      ) ||
      !Array.isArray(raw.models)
    )
      throw new Error("Unsupported installed adapter");
    const provider = raw.provider as string,
      models = raw.models as string[],
      maxOutputTokens = raw.maxOutputTokens as number;
    if (provider === "codex-cli")
      throw new Error(
        "Codex read-only cannot enforce the separate project-code execution boundary; live development is disabled for this adapter",
      );
    if (
      raw.executable !== undefined ||
      raw.prefixArgs !== undefined ||
      raw.workingDirectory !== undefined ||
      (raw.apiKeyEnvironmentVariable !== undefined &&
        (typeof raw.apiKeyEnvironmentVariable !== "string" ||
          !/^[A-Z_][A-Z0-9_]*$/.test(raw.apiKeyEnvironmentVariable)))
    )
      throw new Error("Invalid API host fields");
    if (provider === "ollama-api") {
      if (
        raw.approvedOrigin !== OLLAMA_ORIGIN ||
        raw.localModelsReviewed !== true ||
        raw.apiKeyEnvironmentVariable !== undefined ||
        raw.freeQuote !== undefined
      )
        throw new Error("Explicit fixed local origin and reviewed local-only models required");
      new OllamaAdapter({
        approvedOrigin: OLLAMA_ORIGIN,
        approvedModels: [models[0]!],
        localModelsReviewed: true,
        generation: { maxOutputTokens },
      });
      if (
        models.some(
          (m) =>
            typeof m !== "string" ||
            !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(m) ||
            /:cloud$/i.test(m),
        )
      )
        throw new Error("Unsupported local model");
      return {
        id: raw.id,
        provider,
        models,
        maxOutputTokens,
        readiness: "configured",
        create: (definition, limits) =>
          new OllamaAdapter({
            approvedOrigin: OLLAMA_ORIGIN,
            approvedModels: [definition.model],
            localModelsReviewed: true,
            allowLiveRequests: true,
            generation: { maxOutputTokens: limits.maxOutputTokens },
            timeoutMs: limits.taskTimeoutMs,
            maxRequestBytes: 65536,
            maxResponseBytes: 65536,
          }),
      };
    }
    if (raw.approvedOrigin !== undefined || raw.localModelsReviewed !== undefined)
      throw new Error("Local permissions cannot apply to a remote API");
    if (provider === "gemini-api") {
      if (
        raw.apiKeyEnvironmentVariable !== undefined ||
        raw.freeQuote !== undefined ||
        models.some((m) => typeof m !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(m))
      )
        throw new Error("Gemini uses a separate fixed GEMINI_API_KEY and explicit model IDs");
      return {
        id: raw.id,
        provider,
        models,
        maxOutputTokens,
        readiness: process.env.GEMINI_API_KEY?.trim() ? "configured" : "credentials_missing",
        create: (definition, limits) =>
          new GeminiAdapter({
            model: definition.model,
            allowLiveRequests: true,
            generation: { maxOutputTokens: limits.maxOutputTokens },
            timeoutMs: limits.taskTimeoutMs,
            maxRequestBytes: 65536,
            maxResponseBytes: 65536,
          }),
      };
    }
    if (provider === "openrouter-api") {
      if (
        raw.apiKeyEnvironmentVariable !== undefined ||
        models.length !== 1 ||
        models[0] !== OPENROUTER_FREE_MODEL
      )
        throw new Error("OpenRouter requires its separate fixed credential and free model");
      const freeQuote = validateOpenRouterFreeQuote(raw.freeQuote);
      return {
        id: raw.id,
        provider,
        models,
        maxOutputTokens,
        readiness: process.env.OPENROUTER_API_KEY?.trim() ? "configured" : "credentials_missing",
        create: (_definition, limits) =>
          new OpenRouterAdapter({
            freeQuote,
            allowLiveRequests: true,
            generation: { maxOutputTokens: limits.maxOutputTokens },
            timeoutMs: limits.taskTimeoutMs,
            maxRequestBytes: 65536,
            maxResponseBytes: 65536,
          }),
      };
    }
    if (raw.freeQuote !== undefined)
      throw new Error("Free pricing evidence is only supported for OpenRouter");
    const variable = raw.apiKeyEnvironmentVariable as string | undefined;
    return {
      id: raw.id,
      provider,
      models,
      maxOutputTokens,
      readiness: process.env[variable ?? "OPENAI_API_KEY"]?.trim()
        ? "configured"
        : "credentials_missing",
      create: (_definition, limits) =>
        new OpenAIAdapter({
          allowLiveRequests: true,
          ...(variable ? { apiKeyEnvironmentVariable: variable } : {}),
          generation: { maxOutputTokens: limits.maxOutputTokens },
          timeoutMs: limits.taskTimeoutMs,
          maxRequestBytes: 65536,
          maxResponseBytes: 65536,
        }),
    };
  });
  return validateDevelopmentHost({ connections, checks: data.checks as FunctionalPreset[] });
}
