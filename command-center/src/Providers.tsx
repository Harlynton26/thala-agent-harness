import type { ConnectionInfo } from "../server/contracts.js";
const providers: Record<string, { name: string; instructions: string }> = {
  offline: {
    name: "Offline simulation",
    instructions: "Built-in echo fixture; no account or network connection required.",
  },
  "offline-fixture": {
    name: "Offline fixture",
    instructions: "A host-installed scripted fixture. It does not call a provider.",
  },
  "openai-api": {
    name: "OpenAI API",
    instructions:
      "Add an openai-api connection and explicit models to .state/development-host.json. Set OPENAI_API_KEY in the server environment and restart THALA. API billing is separate from ChatGPT/Codex subscriptions.",
  },
  "openrouter-api": {
    name: "OpenRouter API",
    instructions:
      "Set OPENROUTER_API_KEY separately. Configure the supported fixed free model and a fresh confirmed zero-price quote using docs/openrouter-free-proposals.md. Paid fallbacks remain disabled.",
  },
  "gemini-api": {
    name: "Google Gemini API",
    instructions:
      "Add a gemini-api host connection with explicit supported model IDs. Set GEMINI_API_KEY in the server environment and restart. This is a text/JSON API integration, not Gemini CLI. Model availability and charges require owner review.",
  },
  "ollama-api": {
    name: "Ollama (local API)",
    instructions:
      "Use an already installed local service and model. Host approval is limited to http://127.0.0.1:11434. Review local models and disable Ollama cloud features (OLLAMA_NO_CLOUD=1 on the Ollama server; restart it). Record approvedOrigin and localModelsReviewed in the host policy. THALA never installs, pulls or starts models.",
  },
  "codex-cli": {
    name: "Codex CLI",
    instructions:
      "The CLI adapter exists, but this interface cannot establish its required proposal-only execution boundary. It is unavailable for live development here. Importing a Codex agent definition does not connect the executable.",
  },
};
export const providerName = (id: string) => providers[id]?.name ?? `${id} (custom adapter)`;
export function connectionReadiness(c: ConnectionInfo): string {
  if (c.readiness === "unsupported") return "Unsupported in this workflow";
  if (c.readiness === "credentials_missing")
    return "API credential missing — configure host environment";
  if (!c.enabled || c.readiness === "unconfigured") return "Not configured — host setup required";
  if (!c.models?.length) return "Model catalog not configured";
  return c.mode === "offline"
    ? "Ready · offline simulation"
    : "Configured · not live-tested · scoped approval required";
}
export function ProviderConnections({ connections }: { connections: readonly ConnectionInfo[] }) {
  return (
    <section aria-label="Provider connections">
      <h2>Provider connections</h2>
      <p>
        Connections are host-managed. These controls do not install software, store keys, authorize
        live requests or contact providers.
      </p>
      <ul className="provider-list">
        {connections.map((c) => (
          <li key={c.id}>
            <h3>{providerName(c.provider)}</h3>
            <p>
              <strong>{connectionReadiness(c)}</strong> · {c.id}
            </p>
            <p>
              Supported models:{" "}
              {c.models?.join(", ") ||
                "None configured. Supply explicit models in the host policy."}
            </p>
            <details>
              <summary>Configuration instructions</summary>
              <p>
                {providers[c.provider]?.instructions ??
                  "Ask the host developer to register an adapter with explicit model and capability metadata. Importing a definition cannot install one."}
              </p>
              <p>
                Guide: <code>docs/provider-connections.md</code>. Host file:{" "}
                <code>.state/development-host.json</code>. Never put credentials in JSON or agent
                instructions.
              </p>
              <p>
                After host setup, restart THALA. No connection test is sent automatically. Proposal
                requests require a separately reviewed scope, request budget and deadline in
                Workflows.
              </p>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
