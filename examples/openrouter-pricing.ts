import { confirmOpenRouterFreeQuote, OPENROUTER_FREE_MODEL } from "../src/index.js";
async function metadata(url: string): Promise<unknown> {
  const control = AbortSignal.timeout(20000);
  const response = await fetch(url, {
    headers: { accept: "application/json" },
    redirect: "error",
    credentials: "omit",
    signal: control,
  });
  if (
    !response.ok ||
    !response.headers.get("content-type")?.startsWith("application/json") ||
    !response.body
  )
    throw new Error("Public pricing metadata unavailable");
  const reader = response.body.getReader();
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.length;
      if (size > 4194304) throw new Error("Metadata size limit");
      chunks.push(next.value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
}
// Explicit metadata-only command: never reads credentials or calls an inference endpoint.
try {
  const catalog = await metadata("https://openrouter.ai/api/v1/models");
  const endpoints = await metadata(
    `https://openrouter.ai/api/v1/models/${OPENROUTER_FREE_MODEL}/endpoints`,
  );
  const freeQuote = confirmOpenRouterFreeQuote(catalog, endpoints);
  console.log(
    JSON.stringify(
      {
        connections: [
          {
            id: "openrouter-free",
            provider: "openrouter-api",
            models: [OPENROUTER_FREE_MODEL],
            maxOutputTokens: 8192,
            freeQuote,
          },
        ],
        checks: [],
      },
      null,
      2,
    ),
  );
} catch {
  console.error(
    "Free text endpoint/pricing confirmation failed; stop without inference or fallback.",
  );
  process.exitCode = 1;
}
