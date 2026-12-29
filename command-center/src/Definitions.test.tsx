import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { useState } from "react";
import { definitionDraft, useDefinitions } from "./Definitions.js";
import { Registry, uniqueAgentId } from "./Registry.js";
import { WorkflowEditor, WorkflowToolbar } from "./WorkflowEditor.js";
import { ProviderConnections } from "./Providers.js";
import type { DefinitionsClient } from "./api.js";
import type { DefinitionPreview } from "../server/definitions.js";
const agent = {
  id: "writer",
  name: "Writer",
  role: "Write proposals",
  instructions: "Return text only.",
  provider: "offline",
  connectionId: "offline-echo",
  model: "fixture",
  capabilities: ["text-output", "handoff-input", "cooperative-cancellation"] as const,
};
const configuration = { agents: [agent], workflows: [] },
  connections = [
    {
      id: "offline-echo",
      provider: "offline",
      mode: "offline" as const,
      enabled: true,
      permissions: "read-only" as const,
      models: ["fixture"],
      capabilities: agent.capabilities,
    },
  ];
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function harness(status: "supported" | "unconfigured" = "supported", workflow = false) {
  const client: DefinitionsClient = {
    list: vi.fn(async () => ({ revision: 0, items: [] })),
    export: vi.fn(async () => definitionDraft(configuration)),
    preview: vi.fn(
      async (text, mode) =>
        ({
          bundle: JSON.parse(text),
          mode,
          digest: "bound-preview",
          revision: 0,
          replacesConfiguration: false,
          stored: true,
          compatibility: [
            { agentId: "writer", status, mode: "offline", reason: "Host connection status" },
          ],
        }) as DefinitionPreview,
    ),
    save: vi.fn(async () => ({ revision: 1, items: [] })),
    activate: vi.fn(async () => ({ revision: 1, items: [] })),
  };
  function Harness() {
    const state = useDefinitions(client, true, configuration),
      [visible, setVisible] = useState(true);
    return (
      <>
        <button onClick={() => setVisible(!visible)}>Navigate</button>
        {visible &&
          (workflow ? (
            <>
              <WorkflowToolbar
                state={state}
                workflows={configuration.workflows}
                workflowId=""
                onSelect={() => {}}
                locked={false}
              />
              <WorkflowEditor state={state} configuration={configuration} locked={false} />
            </>
          ) : (
            <Registry
              state={state}
              configuration={configuration}
              connections={connections}
              locked={false}
            />
          ))}
      </>
    );
  }
  render(<Harness />);
  return client;
}
function importDraft() {
  fireEvent.click(screen.getByRole("button", { name: "Import Agent" }));
  fireEvent.change(screen.getByLabelText("Paste agent, team or versioned definition JSON"), {
    target: { value: JSON.stringify(definitionDraft(configuration)) },
  });
}
it("refreshes saved definitions on return and shows only one latest snapshot per agent ID", async () => {
  const client = harness();
  await screen.findByRole("heading", { name: "Active agents" });
  client.list = vi.fn(async () => ({
    revision: 2,
    items: [
      {
        id: "writer",
        name: "Writer",
        version: "1.0.0",
        agents: 1,
        teams: 0,
        workflows: 0,
        agentSummaries: [agent],
      },
      {
        id: "team",
        name: "Latest team",
        version: "2.0.0",
        agents: 1,
        teams: 1,
        workflows: 0,
        agentSummaries: [agent],
      },
    ],
  }));
  fireEvent.click(screen.getByRole("button", { name: "Navigate" }));
  fireEvent.click(screen.getByRole("button", { name: "Navigate" }));
  await screen.findByRole("button", { name: "Edit saved Writer 2.0.0" });
  expect(screen.queryByRole("button", { name: "Edit saved Writer 1.0.0" })).toBeNull();
  expect(client.list).toHaveBeenCalled();
});
it("preserves pending criteria approval during navigation without activating automatically", async () => {
  const client = harness();
  importDraft();
  fireEvent.click(screen.getByRole("button", { name: "Review activation" }));
  await screen.findByRole("heading", { name: "Activation preview" });
  fireEvent.click(screen.getByRole("checkbox", { name: /I independently reviewed/ }));
  fireEvent.click(screen.getByRole("button", { name: "Navigate" }));
  fireEvent.click(screen.getByRole("button", { name: "Navigate" }));
  expect(
    (screen.getByRole("checkbox", { name: /I independently reviewed/ }) as HTMLInputElement)
      .checked,
  ).toBe(true);
  expect(client.activate).not.toHaveBeenCalled();
});
it("starts with lists and prominent actions rather than configuration forms", async () => {
  harness();
  await screen.findByRole("heading", { name: "Active agents" });
  for (const name of ["New Agent", "Import Agent", "Export Agent"])
    expect(screen.getByRole("button", { name })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Manage Connections" }).getAttribute("href")).toBe(
    "#/settings/providers",
  );
  expect(screen.queryByLabelText("Instructions")).toBeNull();
  expect(screen.getByText("Ready · offline simulation")).toBeTruthy();
});
it("generates editable unique IDs from the name with only basic required fields", async () => {
  const client = harness();
  fireEvent.click(await screen.findByRole("button", { name: "New Agent" }));
  for (const [label, value] of [
    ["Name", "Writer"],
    ["Role", "Review"],
    ["Instructions", "Review untrusted text."],
  ])
    fireEvent.change(screen.getByLabelText(label!), { target: { value } });
  expect((screen.getByLabelText("Agent ID") as HTMLInputElement).value).toBe("writer-2");
  fireEvent.submit(screen.getByRole("form", { name: "Agent editor" }));
  await screen.findByRole("heading", { name: "Import preview" });
  const b = JSON.parse(vi.mocked(client.preview).mock.calls[0]![0]);
  expect(b.configuration.agents[0].id).toBe("writer-2");
  expect(b.version).toBe("1.0.0");
  expect(b.configuration.workflows).toEqual([]);
  expect(client.save).not.toHaveBeenCalled();
  expect(uniqueAgentId("123 !!!", ["agent"])).toBe("agent-2");
});
it("retains form state and manual ID edits across navigation", async () => {
  harness();
  fireEvent.click(await screen.findByRole("button", { name: "New Agent" }));
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Analyst" } });
  fireEvent.change(screen.getByLabelText("Agent ID"), { target: { value: "my-analyst" } });
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Review analyst" } });
  fireEvent.click(screen.getByRole("button", { name: "Navigate" }));
  fireEvent.click(screen.getByRole("button", { name: "Navigate" }));
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Review analyst");
  expect((screen.getByLabelText("Agent ID") as HTMLInputElement).value).toBe("my-analyst");
});
it("editing visible agent fields invalidates activation of a previously saved form draft", async () => {
  harness();
  fireEvent.click(await screen.findByRole("button", { name: "New Agent" }));
  for (const [label, value] of [
    ["Name", "Analyst"],
    ["Role", "Review"],
    ["Instructions", "Review text."],
  ])
    fireEvent.change(screen.getByLabelText(label!), { target: { value } });
  fireEvent.submit(screen.getByRole("form", { name: "Agent editor" }));
  await screen.findByRole("heading", { name: "Import preview" });
  fireEvent.click(screen.getByRole("button", { name: "Save definition" }));
  await screen.findByRole("button", { name: "Review activation" });
  fireEvent.change(screen.getByLabelText("Role"), { target: { value: "Changed role" } });
  expect(screen.queryByRole("button", { name: "Review activation" })).toBeNull();
  expect(screen.getByRole("button", { name: "Review agent definition" })).toBeTruthy();
});
it("loads bounded file drafts and rejects oversize before reading", async () => {
  const client = harness();
  fireEvent.click(await screen.findByRole("button", { name: "Import Agent" }));
  const text = JSON.stringify(definitionDraft(configuration));
  fireEvent.change(screen.getByLabelText("Import JSON file"), {
    target: { files: [{ size: text.length, text: async () => text }] },
  });
  await screen.findByText("File loaded. Preview before saving.");
  expect(client.preview).not.toHaveBeenCalled();
  const read = vi.fn();
  fireEvent.change(screen.getByLabelText("Import JSON file"), {
    target: { files: [{ size: 32769, text: read }] },
  });
  await screen.findByRole("alert");
  expect(read).not.toHaveBeenCalled();
  expect(client.save).not.toHaveBeenCalled();
});
it("stores before separate reviewed activation, without implicit authorization", async () => {
  const client = harness();
  importDraft();
  fireEvent.click(screen.getByRole("button", { name: "Preview import" }));
  await screen.findByRole("heading", { name: "Import preview" });
  fireEvent.click(screen.getByRole("button", { name: "Save definition" }));
  await screen.findByText(/Definition saved/);
  expect(client.activate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Review activation" }));
  await screen.findByRole("heading", { name: "Activation preview" });
  expect(
    (screen.getByRole("button", { name: "Activate reviewed definition" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: /I independently reviewed/ }));
  fireEvent.click(screen.getByRole("button", { name: "Activate reviewed definition" }));
  await waitFor(() =>
    expect(client.activate).toHaveBeenCalledWith(expect.any(String), "bound-preview", true),
  );
});
it("blocks unconfigured activation even after criteria review", async () => {
  const client = harness("unconfigured");
  importDraft();
  fireEvent.click(screen.getByRole("button", { name: "Review activation" }));
  await screen.findByRole("heading", { name: "Activation preview" });
  fireEvent.click(screen.getByRole("checkbox", { name: /I independently reviewed/ }));
  expect(
    (screen.getByRole("button", { name: "Activate reviewed definition" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  expect(client.activate).not.toHaveBeenCalled();
});
it("keeps malformed and unsupported imports editable and rejects them", async () => {
  const client = harness();
  client.preview = vi.fn(async () => {
    throw Error();
  });
  importDraft();
  fireEvent.change(screen.getByLabelText("Paste agent, team or versioned definition JSON"), {
    target: { value: '{"configuration":{"agents":[null]},"command":"bad"}' },
  });
  fireEvent.click(screen.getByRole("button", { name: "Preview import" }));
  await screen.findByRole("alert");
  expect(screen.getByLabelText("Paste agent, team or versioned definition JSON")).toBeTruthy();
  expect(client.save).not.toHaveBeenCalled();
});
it("exports an individual agent envelope and explicit download link", async () => {
  const NativeURL = URL;
  vi.stubGlobal(
    "URL",
    class extends NativeURL {
      static createObjectURL() {
        return "blob:fixture";
      }
      static revokeObjectURL() {}
    },
  );
  harness();
  fireEvent.click(await screen.findByRole("button", { name: "Export Writer" }));
  const field = (await screen.findByLabelText("Export JSON")) as HTMLTextAreaElement;
  expect(JSON.parse(field.value)).toMatchObject({ format: "thala.agent", schemaVersion: 1, agent });
  await waitFor(() =>
    expect(
      screen.getByRole("link", { name: "Download definition JSON" }).getAttribute("href"),
    ).toBe("blob:fixture"),
  );
  expect(field.readOnly).toBe(true);
});
it("assigns active agents and explicit acceptance criteria within Workflows", async () => {
  const client = harness("supported", true);
  fireEvent.click(await screen.findByRole("button", { name: "New Workflow" }));
  for (const [label, value] of [
    ["Workflow name", "Review plan"],
    ["Task name", "Plan"],
    ["Task instructions", "Return marker"],
    ["Task input", "READY"],
    ["Independently expected text", "READY"],
    ["Established reference label", "host/fixture/v1"],
  ])
    fireEvent.change(screen.getByLabelText(label!), { target: { value } });
  fireEvent.change(screen.getByLabelText("Assigned agent"), { target: { value: "writer" } });
  fireEvent.submit(screen.getByRole("form", { name: "Task editor" }));
  fireEvent.click(screen.getByRole("button", { name: "Review workflow definition" }));
  await screen.findByRole("heading", { name: "Import preview" });
  const b = JSON.parse(vi.mocked(client.preview).mock.calls[0]![0]);
  expect(b.configuration.workflows[0].tasks[0]).toMatchObject({
    agentId: "writer",
    acceptanceCriteria: [{ expected: "READY", referenceId: "host/fixture/v1" }],
  });
  expect(client.activate).not.toHaveBeenCalled();
});
it("shows actionable statuses and provider names without connection requests", () => {
  render(
    <ProviderConnections
      connections={[
        ...connections,
        {
          ...connections[0]!,
          id: "gemini-api",
          provider: "gemini-api",
          mode: "live",
          readiness: "credentials_missing",
          enabled: true,
        },
        {
          ...connections[0]!,
          id: "codex-cli",
          provider: "codex-cli",
          mode: "live",
          readiness: "unsupported",
          enabled: false,
        },
      ]}
    />,
  );
  expect(screen.getByRole("heading", { name: "Google Gemini API" })).toBeTruthy();
  expect(screen.getByText(/API credential missing/)).toBeTruthy();
  expect(screen.getByText("Unsupported in this workflow")).toBeTruthy();
  expect(screen.getByText(/GEMINI_API_KEY/)).toBeTruthy();
});
