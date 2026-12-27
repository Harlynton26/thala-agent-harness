# Optional HTTP model adapters

## Scope and documentation

This implementation extends the existing provider-neutral `ModelAdapter` contract without replacing orchestration, CLI adapters, or independent verification. It adds no runtime dependencies. Development, automated tests, and all demonstrations use offline fixtures. No live API request, API credential provisioning, account/credit purchase, or paid service was used. The earlier one-shot CLI smoke authorization does not authorize API requests and is not reused.

Official documentation consulted:

- [Responses API reference](https://developers.openai.com/api/reference/python/resources/responses/methods/create) for request and response fields.
- [Text generation](https://developers.openai.com/api/docs/guides/text) for interpreting the output array rather than assuming the first item contains the candidate.
- [API authentication](https://developers.openai.com/api/reference/overview) for bearer authentication.
- [API error codes](https://developers.openai.com/api/docs/guides/error-codes) for HTTP authentication, permission, rate-limit, and server-error categories.

The reference is used as a REST contract, not a dependency on its example SDK. No model name or current price is built into the adapter.

## Boundaries and configuration

`HttpTransport` accepts a POST request containing a URL, immutable header map, JSON string body, and AbortSignal. It returns status, response headers, an asynchronous byte stream, and a prompt `cancel()` operation. Injected transports are trusted application code and explicitly declare `live` or `offline` mode. The label is a host attestation, not a sandbox: a malicious fixture implementation can perform its own I/O outside these interfaces.

`FetchHttpTransport` is the default live implementation using Node.js native fetch. It follows no redirects, sends no cookie credentials or referrer, has no application retry loop, and does not log request/response data. A custom transport must obey the same no-retry and cleanup contract. Transient DNS/TCP behavior inside the runtime is not claimed to be a count of model requests.

`HttpModelAdapter` owns authorization, per-request environment credential lookup, byte limits, deadline/cancellation propagation, error handling, and safe execution metadata. Its trusted `HttpModelProtocol` specifies an HTTPS endpoint, authentication header scheme/environment-variable name, encoder, and decoder. URL credentials, queries, and fragments are rejected. Generated output cannot select an endpoint, headers, authentication variables, or tools.

`OpenAIAdapter` fixes the endpoint to `https://api.openai.com/v1/responses` and the authentication scheme to bearer. There is no arbitrary base-URL override in this provider adapter. Future providers can supply another vetted protocol to the generic adapter.

```ts
// Constructing this adapter does not send a request or read a key.
const adapter = new OpenAIAdapter({
  generation: { maxOutputTokens: 256 },
  timeoutMs: 30_000,
  maxRequestBytes: 65_536,
  maxResponseBytes: 262_144,
  // allowLiveRequests remains false; a live request requires new owner authorization.
});
const agent = new AdapterAgent({
  id: 'api-worker', description: 'Owner-configured model worker',
  model: ownerApprovedModelIdentifier,
}, adapter);
```

Models are explicitly selected via `AgentConfig.model`, forwarded in `ModelRequest.model`, or supplied in a direct `generate` call. No default model, model discovery request, or silent substitution occurs. Identifiers must be nonblank and match the adapter's bounded identifier syntax. Snapshot model IDs can be supplied when desired; availability remains the owner's responsibility.

`generation.maxOutputTokens` is required and must be an integer from 1 through 1,000,000; this is THALA's configuration bound, not a claim that every model accepts that budget. Optional `temperature` (0–2) and `topP` (0–1) must be finite. Only these selected fields are forwarded. Models may reject particular parameters or smaller token limits with HTTP 400. THALA reports the error without changing configuration or retrying.

## Authorization and API authentication

The native transport is `live`; `allowLiveRequests` defaults to false. The generic adapter rejects unapproved live requests before reading credentials or invoking the transport. After a separate explicit owner authorization, the host may deliberately enable that option for the intended use. Offline transports require no live authorization, receive no Authorization header, and do not read credentials.

Authorized OpenAI requests read only `process.env.OPENAI_API_KEY`, or the environment variable named by `apiKeyEnvironmentVariable`. There is no literal-key constructor option, environment-file loader, disk credential cache, CLI login fallback, or login/token refresh command. CLI sign-in and API authentication are separate. Neither prior CLI approval nor a configured `CODEX_API_KEY` is automatically consulted by this adapter.

Missing/blank, oversized, or newline-containing values fail before transport send. Keys are read on every authorized request and are not cached in adapter fields, configuration snapshots, result contracts, files, or logs. The credential necessarily exists transiently in process memory and the HTTP request header; JavaScript strings and runtime internals cannot be securely zeroized or hidden from trusted code in the same process. A trusted injected live transport must not retain or log headers.

Errors use static classifications, never provider messages or transport exception strings. Raw requests, headers, error bodies, and successful response bodies are not attached to HTTP metadata. A complete credential echoed in normalized candidate text is rejected rather than returned. This is not a general data-loss-prevention guarantee: candidate text may contain other sensitive information or partial/encoded secrets and should not be logged indiscriminately. Lifecycle logs remain content-free. Real keys were neither read nor needed during development; tests use isolated synthetic environment variables only.

## Request policy and normalization

The adapter sends the chosen model, instruction, and JSON-encoded input/handoff as text. It sets `max_output_tokens`, `stream: false`, `background: false`, `store: false`, `tools: []`, `tool_choice: 'none'`, and `parallel_tool_calls: false`. It does not expose arbitrary request-body overrides, saved conversations, previous response IDs, tool registration, automatic continuations, or tool dispatch. Asking the API not to store a response does not override the provider's separate operational/security retention policies.

The parser requires a completed response and completed assistant messages, aggregates all text parts in order without trimming or normalization, and can skip preceding reasoning items without recording or executing them. It does not rely on an SDK's convenience `output_text` field. Tool calls, unknown item/content types, refusals, in-progress/failed/incomplete responses, malformed text, and missing text fail closed. Partial text is never completed automatically or accepted as a finished candidate. The normal independent verifier is still mandatory; a completed HTTP response is not acceptance evidence.

Available usage is normalized as follows:

| Provider field | THALA field |
| --- | --- |
| `usage.input_tokens` | `usage.inputTokens` |
| `usage.output_tokens` | `usage.outputTokens` |
| `usage.total_tokens` | `usage.totalTokens` |
| `usage.input_tokens_details.cached_tokens` | `usage.cachedInputTokens` |
| `usage.output_tokens_details.reasoning_tokens` | `usage.reasoningTokens` |

Known counts must be nonnegative safe integers; inconsistent cached/reasoning subsets are rejected. Missing counts stay absent, and totals are not fabricated. A reported output count exceeding the configured cap is rejected. Token counts are provider-reported diagnostics, not independently verified billing or proof of correct work. When a known incomplete/refused response supplies valid usage, it can be retained on the failed execution; HTTP error bodies are intentionally discarded, so their usage cannot be recovered.

`ModelResponse`, structured agent responses, and task results carry optional normalized usage. `ExecutionMetadata` now discriminates `kind: 'subprocess'` from `kind: 'http'`. Narrow `execution.kind` before reading process-specific fields such as `exitCode`; existing CLI tests add that narrowing without changing their expectations. HTTP reports contain status, HTTP status code, duration, request/response byte counts, and optional numeric retry-after milliseconds. No raw body or header is included. Existing string-returning agents still work.

## Bounds, errors, and lifecycle

The defaults are a 60-second HTTP operation budget, a 64 KiB serialized request cap, and a 256 KiB response cap. Byte limits are configurable from 1 byte to 16 MiB. The response length is checked against a usable Content-Length header and against every received chunk before retaining it. Content is read incrementally rather than calling unbounded `response.text()`/`response.json()`. Invalid UTF-8, JSON, chunks, or transport envelopes fail closed. Only JSON content types are accepted. Non-success HTTP bodies are cancelled without reading or logging them.

HTTP statuses 401, 403, and 429 map to `unauthorized`, `forbidden`, and `rate_limited`. Other non-2xx statuses, including redirects and server errors, map to `http_error`. Transport/send/body failures map to `network_error`; other statuses include authorization/credential failures, byte-limit breaches, malformed/unexpected responses, incomplete generation, refusal, cancellation, timeout, and success. A safe numeric Retry-After may be recorded, but THALA never waits and resends. Billing/quota errors can also arrive as 429 and are not distinguished from throttling because raw error bodies are discarded; no credit purchase or billing action occurs.

ExecutionControl applies the earlier HTTP/task/run deadline across request delivery, body consumption, parsing, and acceptance. Expiry is checked again after asynchronous returns; late sends and body reads cannot complete tasks or create handoffs. A late response object is cancelled even after the caller stopped waiting. Harness timers and abort listeners are removed on success and all failure paths; body cancellation is requested in finally. A standalone HTTP deadline produces a task timeout with HTTP scope, while engine-owned interruption takes precedence. Cancellation and deadlines continue to apply during independent verification under the existing task/run scopes.

Cancellation cannot guarantee that the provider stops computation or billing after receiving the request, undo side effects, interrupt arbitrary synchronous code, or compel a non-cooperative injected transport to release resources. A run interrupted by its outer deadline can return before HTTP cleanup finishes and may lack final HTTP diagnostics. Parsing memory/object overhead and runtime network buffers are not fully bounded by the raw-byte cap. Unsupported response fields fail closed; no streaming, image/audio output, schema mode, direct tools, or provider compatibility matrix is implemented.

## Offline demonstrations and preserved CLI limits

```sh
npm run typecheck
npm test
npm run demo
npm run demo:cli
npm run demo:api
```

The API demo injects an in-memory Responses fixture, uses explicitly synthetic model/usage values, verifies exact outputs, and collects a two-agent handoff through the same engine. It performs no HTTP or model call and needs no credentials, account, credits, or paid service. Native fetch behavior is tested behind a mocked fetch function; simulated live-boundary transports test consent and credential handling without networking.

No CLI permission flags, subprocess transport, authentication profiles, or termination behavior are expanded. The [documented CLI limits](cli-integration.md) remain: Windows terminates only the direct child; POSIX process groups are best effort and can miss escaping descendants. Complete process-tree isolation is not claimed. No RAG, persistent memory, automatic retries, storage backend, distributed execution, or GUI is added.

## Validation results

Validation ran in the existing reconciled repository on Windows with Node.js v26.12.1:

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed with strict TypeScript settings |
| `npm test` | 145 passed; zero failed, cancelled, or skipped |
| `npm run demo` | Passed; original mock orchestration and verification |
| `npm run demo:cli` | Passed; existing offline subprocess handoff |
| `npm run demo:api` | Passed; two offline API candidates, exact verification, handoff, and normalized usage |
| Full diff | Sixteen intended files; whitespace review passed; no known credential or machine-home-path patterns found |
| Compatibility/privacy | CLI transport/permission code, ExecutionControl, lockfile, license, ignore rules, and documented subprocess limits unchanged; no runtime dependencies added |

Coverage includes explicit consent, API/CLI auth separation, per-request synthetic credentials, header injection rejection, 401/403/429/server/network errors, no retries, redirect refusal, byte bounds, invalid UTF-8/JSON/envelopes, output-token caps, refusals/tools/incomplete output, usage normalization, late sends/body reads, cancellation races, timer/listener cleanup, and independent verification before handoff. All 98 pre-existing tests still pass; CLI tests only add type narrowing for the new metadata union.

No live API or model request, actual API key lookup, paid-service requirement, credit purchase, CLI permission expansion, or GitHub push occurred during this implementation. Native fetch was exercised only behind an injected fetch fixture. Live model availability, authentication, rate limits, generation-parameter compatibility, and remote cancellation/billing behavior remain untested. Phase 2B was reviewed and validated before its local checkpoint. No changes were pushed.

OpenRouter is available as an optional, fixed free-model proposal adapter with separate environment credentials and mandatory zero-price guards. See [OpenRouter free proposals](openrouter-free-proposals.md). It is not automatically enabled and does not enable project execution.
# Optional proposal providers

Gemini generateContent and the fixed local Ollama generate endpoint now reuse the bounded HTTP infrastructure. Both are proposal-only in the application and validated with offline transports. Neither is enabled or tested live by importing an agent. See [Provider connections](provider-connections.md) for exact host configuration, official protocol references, separate credentials and remaining local-service/isolation boundaries.
