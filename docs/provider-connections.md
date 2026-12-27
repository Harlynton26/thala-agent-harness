# Provider connections and first setup

Importing an agent imports configuration data. It does **not** connect an executable, install a model, register an adapter, supply credentials or authorize requests. Settings → Provider connections shows actual host bindings, their explicit model catalogs, configuration instructions and readiness. There is deliberately no browser key field, arbitrary endpoint field, model download button or automatic connection probe.

| Connection | Implemented capability | Remaining setup / limits |
| --- | --- | --- |
| Offline simulation | Built-in text echo, deterministic fixture workflows | No provider account or network required. Not evidence of planning ability. |
| OpenAI API | Existing bounded text Responses adapter | Host model allowlist and API environment credential; separate from CLI authentication/subscriptions. |
| OpenRouter API | Existing fixed, confirmed-free JSON proposal adapter | Separate OPENROUTER_API_KEY, current zero-price evidence; no paid fallback. See the existing free-proposal guide. |
| Google Gemini API | Optional text/JSON `generateContent` adapter | Explicit Gemini model IDs and GEMINI_API_KEY; no Gemini CLI, Vertex authentication or Interactions adapter. Proposal-only in this application. |
| Ollama local API | Optional non-streaming JSON `/api/generate` adapter | Existing reviewed local model/service at the one approved origin; no cloud integration, model management or arbitrary endpoints. Proposal-only. |
| Codex CLI | Existing core read-only subprocess adapter | Unavailable for live development in this interface: required execution boundary is not established. Importing definitions cannot remove this restriction. |

## Host setup (owner approval required before real use)

1. Obtain owner approval for the provider/service, data disclosure, allowed model(s), request ceiling, token budget and deadline. Do not enter credentials in agent instructions or definition JSON.
2. A host administrator edits the ignored local `.state/development-host.json`. Existing directory, project-check and Git policies remain separate. Merge approved connections into the existing file rather than overwriting unrelated settings.
3. Set credentials in the environment of the THALA server process. Gemini reads only `GEMINI_API_KEY`; OpenRouter reads only `OPENROUTER_API_KEY`. OpenAI retains its existing environment-only credential configuration. CLI sign-in is never used as an API credential.
4. Restart THALA. Settings will show configured models and whether the required credential is present. **Configured is not connected/tested**: no network request is sent by loading policy or viewing Settings. Missing credentials are actionable and block reviewed definition activation; even a direct configured run cannot send a request without its separate scope and HTTP authorization checks.
5. New Agent → choose the connection, an explicitly configured model, name, role and instructions. Review → save → separately review activation. Assign the active agent in Workflows.
6. For a real proposal workflow, establish independent schema/reference criteria first. Choose the proposal task and a later review task with a declared handoff. Select proposal-only scope (no project check), inspect approved source paths and exact limits, prepare configured development, and obtain fresh explicit scoped approval before starting. No project-code execution is needed to generate proposals. File application, project-code execution, commits and pushing still require their own approvals.

Example **shape only** for a Gemini host binding; replace `YOUR_APPROVED_MODEL_ID` with an account-supported `generateContent` text/JSON model before use. This is not a model recommendation or a claim of current availability:

```json
{"connections":[{"id":"gemini-proposals","provider":"gemini-api","models":["YOUR_APPROVED_MODEL_ID"],"maxOutputTokens":4096}],"checks":[]}
```

For Ollama, approve only an already installed service at `http://127.0.0.1:11434`. Before setting `localModelsReviewed: true`, the host must review model manifests/aliases and establish that the service is local-only, including disabling cloud features on the **Ollama server** (`OLLAMA_NO_CLOUD=1`, restart it and inspect its configuration/logs). THALA does not make that system change. Replace `YOUR_INSTALLED_LOCAL_MODEL` below; it does not trigger an installation:

```json
{"connections":[{"id":"ollama-proposals","provider":"ollama-api","models":["YOUR_INSTALLED_LOCAL_MODEL"],"maxOutputTokens":4096,"approvedOrigin":"http://127.0.0.1:11434","localModelsReviewed":true}],"checks":[]}
```

Cloud-suffixed names, different ports, localhost aliases, remote origins, paths, query parameters and credential fields reject. Each adapter instance binds one approved model. A trusted service could still use a deceptive local alias or proxy: the declaration is a host trust boundary, not proof of network isolation. No software/model installation or actual service call was performed during implementation.

## Protocol and execution decisions

Both adapters reuse THALA's injectable HTTP transport and execution control. Gemini pins a validated model resource on Google's HTTPS host and sends a non-streaming text request with JSON response MIME, one candidate, an explicit token ceiling and no tools. Only a completed text candidate is accepted. Thought parts are discarded; function calls and other modalities reject. Available prompt, candidate, thought and total token counts are normalized; candidate plus thought tokens count against the output ceiling. Unsupported model parameters or retired models fail rather than switching models.

Ollama sends `stream:false`, `format:"json"`, `think:false`, `keep_alive:0` and explicit `options.num_predict` to the fixed local generate endpoint. The shared adapter permits unauthenticated HTTP only for that exact endpoint; remote APIs retain HTTPS/authentication requirements. It never calls tags/show/pull/create/delete, follows redirects or discovers arbitrary local services. Unexpected models, tools, thinking output, truncation and malformed/non-object JSON reject. A reviewed service/model must support these options; incompatibility does not trigger a fallback.

Both preserve request/response byte bounds, cancellation, deadlines, sanitized failures, independent verification and available token usage. No SDK/runtime dependency, retry loop, autonomous tool execution or live test was added. Authentication, rate limits, network failures, oversized responses and late replies are exercised through offline transports. Costs and actual model reachability remain **unavailable/unverified**. Gemini can incur API charges; existing consumer subscriptions must not be assumed to cover API usage. Local inference uses host resources and is not automatically free of resource costs. Cancellation cannot guarantee that a provider/service stops computation or reverses side effects.

Trusted adapter/transport code, verifier/observer honesty, filesystem races and subprocess termination/isolation limitations remain. This work does not establish a safe boundary for running hostile generated project code. Existing benchmark references and unresolved findings are preserved.

## Official references reviewed

- [Gemini generateContent REST reference](https://aistudio.google.com/api-reference/generate-content): request, JSON configuration, finish reasons and usage metadata. Current general guides emphasize Interactions; this adapter deliberately implements only the still-documented generateContent contract.
- [Gemini text generation and API-key header](https://aistudio.google.com/docs/text-generation).
- [Ollama generate endpoint](https://docs.ollama.com/api/generate): generation, stream/think options, completion reason and token counts.
- [Ollama authentication](https://docs.ollama.com/api/authentication): local API versus cloud credentials.
- [Ollama local/cloud FAQ](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features): cloud-disable configuration and local service boundary.

These documents define a protocol, not proof that an installed server/model or an account works. No live verification is claimed.
