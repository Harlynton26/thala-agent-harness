import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { App } from "./App.js";
import type { CenterClient } from "./api.js";
import type { Snapshot } from "../server/contracts.js";
import { duration, label, taskState } from "./view-model.js";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});
function go(name: string) {
  if (
    ["Appearance", "Provider Connections", "Permissions and Execution"].includes(name) &&
    !screen.queryByRole("link", { name })
  )
    fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  if (
    ["Changes", "Git", "Preview", "Files"].includes(name) &&
    !screen.queryByRole("link", { name })
  )
    fireEvent.click(screen.getByRole("link", { name: "Workspace" }));
  if (
    ["Agent Registry", "Verification", "Logs", "Run History"].includes(name) &&
    !screen.queryByRole("link", { name })
  )
    fireEvent.click(screen.getByRole("link", { name: "Agent Room" }));
  fireEvent.click(screen.getByRole("link", { name }));
}
function initial(): Snapshot {
  const tasks = ["survey", "analyze", "seal"].map((id, i) => ({
    id,
    agentId: ["oracle", "nautilus", "aegis"][i]!,
    instruction: "Offline fixture",
    input: "",
    acceptanceCriteria: [
      {
        id: "exact",
        description: "Match the fixed reference.",
        verifierId: "text.equals",
        expected: ["SIGNAL: ATLAS-07", "PATTERN: STABLE", "REPORT: VERIFIED"][i]!,
      },
    ],
  }));
  const snapshot: Snapshot = {
    agents: [
      { id: "oracle", name: "ORACLE", role: "Signal cartographer", glyph: "01" },
      { id: "nautilus", name: "NAUTILUS", role: "Pattern analyst", glyph: "02" },
      { id: "aegis", name: "AEGIS", role: "Report custodian", glyph: "03" },
    ],
    workflows: [
      { id: "atlas-survey", name: "Survey", description: "", tasks },
      { id: "verification-check", name: "Challenge", description: "", tasks },
    ],
    run: null,
  };
  snapshot.configuration = {
    agents: snapshot.agents.map((a) => ({
      id: a.id,
      name: a.name,
      role: a.role,
      instructions: "Offline fixture",
      provider: "offline",
      connectionId: "offline-echo",
      model: "fixture",
      capabilities: ["text-output", "handoff-input", "cooperative-cancellation"],
    })),
    workflows: snapshot.workflows,
  };
  snapshot.connections = [
    {
      id: "offline-echo",
      provider: "offline",
      mode: "offline",
      enabled: true,
      models: ["fixture"],
      permissions: "read-only",
      capabilities: ["text-output", "handoff-input", "cooperative-cancellation"],
    },
  ];
  return snapshot;
}
function running(): Snapshot {
  return {
    ...initial(),
    run: {
      workflowId: "atlas-survey",
      status: "running",
      startedAt: new Date().toISOString(),
      durationMs: 20,
      taskDurations: {},
      events: [
        { type: "run.started", runId: "fixture", timestamp: "2026-12-20T12:00:00.000Z" },
        {
          type: "task.started",
          taskId: "survey",
          agentId: "oracle",
          runId: "fixture",
          timestamp: "2026-12-20T12:00:00.020Z",
        },
      ],
    },
  };
}
function harness(value = initial(), additions: Partial<CenterClient> = {}) {
  let receive: (snapshot: Snapshot) => void = () => {};
  const client: CenterClient = {
    definitions: {
      list: vi.fn(async () => ({ revision: 0, items: [] })),
      preview: vi.fn(),
      save: vi.fn(),
      activate: vi.fn(),
      export: vi.fn(),
    },
    connect: vi.fn(async (signal, handler) => {
      receive = handler;
      handler(value);
      await new Promise<void>((resolve) =>
        signal.addEventListener("abort", () => resolve(), { once: true }),
      );
    }),
    start: vi.fn(async () => {}),
    cancel: vi.fn(async () => {}),
    configure: vi.fn(async () => {}),
    intervene: vi.fn(async () => {}),
    select: vi.fn(async () => {}),
  };
  Object.assign(client, additions);
  render(<App client={client} />);
  return { client, publish: (snapshot: Snapshot) => act(() => receive(snapshot)) };
}
describe("THALA Agent Room interface", () => {
  it("shows offline policy, real empty state, registered agents, and accessible controls", async () => {
    harness();
    await screen.findByRole("main");
    expect(screen.queryByText("OFFLINE SIMULATION")).toBe(null);
    expect(screen.getByText("No exchanged messages yet. Run a workflow to begin.")).toBeTruthy();
    go("Agent Registry");
    expect(screen.getByRole("button", { name: "Edit ORACLE" })).toBeTruthy();
    go("Workflows");
    expect(
      (screen.getByRole("button", { name: /Run workflow/ }) as HTMLButtonElement).disabled,
    ).toBe(false);
    expect((screen.getByRole("button", { name: "Cancel run" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByRole("combobox", { name: "Workflow to run" })).toBeTruthy();
    go("Settings");
    go("Provider Connections");
    expect(screen.getByText("Ready · offline simulation")).toBeTruthy();
    go("Agent Room");
    expect(screen.getByRole("link", { name: "Skip to content" })).toBeTruthy();
    expect(screen.getByRole("log")).toBeTruthy();
  });
  it("submits only the chosen fixed workflow and connects cancellation to the client", async () => {
    const h = harness();
    await screen.findByRole("main");
    go("Workflows");
    fireEvent.change(screen.getByRole("combobox", { name: "Workflow to run" }), {
      target: { value: "verification-check" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Run workflow/ }));
    await waitFor(() => expect(h.client.start).toHaveBeenCalledWith("verification-check"));
    h.publish(running());
    expect(
      (screen.getByRole("button", { name: /Run workflow/ }) as HTMLButtonElement).disabled,
    ).toBe(true);
    go("Agent Room");
    fireEvent.click(screen.getByRole("button", { name: "Cancel run" }));
    await waitFor(() => expect(h.client.cancel).toHaveBeenCalledTimes(1));
  });
  it("renders actual events, duration, failure evidence, and treats output as plain text", async () => {
    const h = harness();
    const value = running();
    const output = "<img src=x onerror=alert(1)>";
    value.run!.status = "failed";
    value.run!.durationMs = 1234;
    value.run!.events.push({
      type: "task.verification_failed",
      taskId: "survey",
      runId: "fixture",
      timestamp: "2026-12-20T12:00:01.200Z",
    });
    value.run!.result = {
      runId: "fixture",
      status: "failed",
      results: [
        {
          taskId: "survey",
          agentId: "oracle",
          status: "failed",
          failureKind: "verification",
          output,
          error: "Reference mismatch",
          verification: {
            status: "failed",
            criteria: [
              {
                criterionId: "exact",
                verifierId: "text.equals",
                status: "failed",
                reason: "Output differs from expected text",
                evidence: [
                  {
                    description: "Exact text comparison",
                    expected: "SIGNAL: ATLAS-07",
                    actual: output,
                  },
                ],
              },
            ],
          },
        },
      ],
    };
    h.publish(value);
    expect(screen.getByLabelText("Selected run")).toBeTruthy();
    go("Logs");
    expect(screen.getByText(/task.verification_failed/)).toBeTruthy();
    expect(screen.getByText(/1.23s/)).toBeTruthy();
    go("Verification");
    expect(screen.getAllByText(output).length).toBeGreaterThan(0);
    expect(screen.getByRole("main").querySelector("img")).toBe(null);
    expect(screen.getByText("Reference mismatch")).toBeTruthy();
    expect(screen.getByText("Output differs from expected text")).toBeTruthy();
    expect(screen.getByText("Exact text comparison")).toBeTruthy();
    expect(screen.getByText("Criterion failed")).toBeTruthy();
  });
  it("shows cancellation stage and skipped agents from settled engine results", async () => {
    const value = running();
    value.run!.status = "cancelled";
    value.run!.result = {
      runId: "fixture",
      status: "cancelled",
      results: [
        {
          taskId: "survey",
          agentId: "oracle",
          status: "cancelled",
          stage: "verification",
          scope: "run",
          reason: "Run cancelled",
        },
        {
          taskId: "analyze",
          agentId: "nautilus",
          status: "skipped",
          reason: "Previous task cancelled",
        },
      ],
    };
    harness(value);
    go("Verification");
    expect(await screen.findByText(/Run cancelled/)).toBeTruthy();
    expect(screen.getByText(/Stage: verification · Scope: run/)).toBeTruthy();
    go("Agent Registry");
    expect(screen.getByRole("heading", { name: "Active agents" })).toBeTruthy();
    go("Verification");
    expect(screen.getByText("No verification report: task cancelled.")).toBeTruthy();
    expect(screen.queryByText(/Evidence appears when the run settles/)).toBe(null);
  });
  it("allows task selection without changing the workflow", async () => {
    harness();
    await screen.findByRole("main");
    go("Verification");
    fireEvent.change(screen.getByRole("combobox", { name: "Verification task" }), {
      target: { value: "analyze" },
    });
    expect(screen.getByText("PATTERN: STABLE")).toBeTruthy();
  });
  it("shows human-review uncertainty without presenting a verified criterion", async () => {
    const value = running();
    value.run!.status = "failed";
    value.run!.result = {
      runId: "fixture",
      status: "failed",
      results: [
        {
          taskId: "survey",
          agentId: "oracle",
          status: "failed",
          failureKind: "verification",
          output: "Candidate",
          error: "Independent evidence unavailable; human review needed",
          verification: {
            status: "review_required",
            criteria: [
              {
                criterionId: "exact",
                verifierId: "text.equals",
                status: "review_required",
                reason: "Independent evidence unavailable; human review needed",
                evidence: [],
              },
            ],
          },
        },
      ],
    };
    harness(value);
    go("Verification");
    expect(await screen.findByText("Human review required")).toBeTruthy();
    expect(screen.queryByText("Criterion passed")).toBe(null);
  });
  it("announces operation failures without pretending execution succeeded", async () => {
    const h = harness();
    await screen.findByRole("main");
    go("Workflows");
    vi.mocked(h.client.start).mockRejectedValueOnce(
      new Error("The local server rejected this operation."),
    );
    fireEvent.click(screen.getByRole("button", { name: /Run workflow/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("rejected");
    go("Agent Room");
    expect(screen.getByText("No exchanged messages yet. Run a workflow to begin.")).toBeTruthy();
  });
  it("disables execution on a disconnected stream and offers explicit reconnection", async () => {
    const client: CenterClient = {
      connect: vi.fn(async () => {
        throw new Error("Local session unavailable.");
      }),
      start: vi.fn(),
      cancel: vi.fn(),
      configure: vi.fn(),
      intervene: vi.fn(),
      select: vi.fn(),
    };
    render(<App client={client} />);
    expect((await screen.findByRole("alert")).textContent).toContain("Local session unavailable");
    go("Workflows");
    expect(
      (screen.getByRole("button", { name: /Run workflow/ }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Reconnect" }));
    await waitFor(() => expect(client.connect).toHaveBeenCalledTimes(2));
  });
  it("aborts the stream when the application unmounts", async () => {
    const h = harness();
    await screen.findByRole("main");
    const signal = vi.mocked(h.client.connect).mock.calls[0]![0];
    cleanup();
    expect(signal.aborted).toBe(true);
  });
});
describe("targeted workflow and settings organization", () => {
  it("groups creation, selection, editing and execution before the workflow plan without dispatch", async () => {
    const h = harness();
    await screen.findByRole("main");
    go("Workflows");
    const toolbar = screen.getByRole("region", { name: "Workflow toolbar" });
    for (const name of [
      "New Workflow",
      "Edit workflow",
      "Advanced configuration",
      "Run workflow",
      "Cancel run",
    ])
      expect(within(toolbar).getByRole("button", { name })).toBeTruthy();
    expect(screen.getAllByRole("combobox", { name: "Workflow to run" })).toHaveLength(1);
    expect(
      toolbar.compareDocumentPosition(screen.getByRole("heading", { name: "Execution plan" })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.change(within(toolbar).getByRole("combobox", { name: "Workflow to run" }), {
      target: { value: "verification-check" },
    });
    fireEvent.click(within(toolbar).getByRole("button", { name: "Edit workflow" }));
    expect((screen.getByLabelText("Workflow name") as HTMLInputElement).value).toBe("Challenge");
    fireEvent.click(within(toolbar).getByRole("button", { name: "Advanced configuration" }));
    expect(screen.getByLabelText("Agent and workflow configuration (JSON)")).toBeTruthy();
    expect(h.client.start).not.toHaveBeenCalled();
    expect(h.client.configure).not.toHaveBeenCalled();
  });
  it("renders one Settings secondary view and preserves back/forward without reconnecting", async () => {
    const h = harness();
    await screen.findByRole("main");
    go("Settings");
    expect(screen.getByRole("navigation", { name: "Settings views" })).toBeTruthy();
    expect(screen.getByLabelText("Appearance preference")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Provider connections" })).toBeNull();
    go("Provider Connections");
    expect(window.location.hash).toBe("#/settings/providers");
    expect(screen.getByRole("heading", { name: "Provider connections" })).toBeTruthy();
    expect(screen.queryByLabelText("Appearance preference")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Permissions and Execution" })).toBeNull();
    go("Permissions and Execution");
    expect(screen.getByText("Engine connected")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Permissions and Execution" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Provider connections" })).toBeNull();
    act(() => window.history.back());
    await screen.findByRole("heading", { name: "Provider connections" });
    act(() => window.history.forward());
    await screen.findByRole("heading", { name: "Permissions and Execution" });
    expect(h.client.connect).toHaveBeenCalledTimes(1);
    expect(h.client.start).not.toHaveBeenCalled();
  });
  it("keeps historical results out of registry, workspace, Settings and workflow setup", async () => {
    const value = running();
    value.run!.status = "failed";
    value.run!.result = {
      runId: "fixture",
      status: "failed",
      results: [
        {
          taskId: "survey",
          agentId: "oracle",
          status: "failed",
          failureKind: "verification",
          output: "wrong",
          error: "Independent reference rejected the candidate",
          verification: {
            status: "failed",
            criteria: [
              {
                criterionId: "exact",
                verifierId: "text.equals",
                status: "failed",
                reason: "Reference rejected",
                evidence: [],
              },
            ],
          },
        },
      ],
    };
    harness(value);
    await screen.findByRole("main");
    expect(screen.getByLabelText("Selected run")).toBeTruthy();
    for (const name of [
      "Agent Registry",
      "Workflows",
      "Workspace",
      "Git",
      "Preview",
      "Settings",
      "Provider Connections",
      "Permissions and Execution",
    ]) {
      go(name);
      expect(screen.queryByLabelText("Selected run")).toBeNull();
      expect(screen.queryByText("Inspect criteria and evidence →")).toBeNull();
    }
    go("Verification");
    expect(screen.getByLabelText("Selected run")).toBeTruthy();
    expect(screen.getByText("Independent reference rejected the candidate")).toBeTruthy();
  });
  it("preserves active cancellation while hiding execution detail on unrelated views", async () => {
    const h = harness(running());
    await screen.findByRole("main");
    go("Workflows");
    expect(screen.getByLabelText("Selected run")).toBeTruthy();
    const toolbar = within(screen.getByRole("region", { name: "Workflow toolbar" }));
    expect(
      (toolbar.getByRole("button", { name: "New Workflow" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (toolbar.getByRole("button", { name: "Edit workflow" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    go("Agent Registry");
    expect(screen.queryByLabelText("Selected run")).toBeNull();
    fireEvent.click(within(screen.getByRole("banner")).getByRole("button", { name: "Cancel run" }));
    await waitFor(() => expect(h.client.cancel).toHaveBeenCalledTimes(1));
    expect(h.client.start).not.toHaveBeenCalled();
  });
});

describe("event-derived view model", () => {
  it("uses missing duration as a dash and never fabricates execution status", () => {
    expect(duration(undefined)).toBe("—");
    expect(duration(0)).toBe("0.00s");
    expect(duration(1250)).toBe("1.25s");
    expect(taskState(initial(), "survey")).toBe("registered");
    expect(taskState(running(), "survey")).toBe("running");
    expect(label("timed_out")).toBe("Timed out");
  });
  it("distinguishes deadlines, verification failure, execution failure, and skipped work", () => {
    for (const [event, expected] of [
      ["task.timed_out", "timed_out"],
      ["task.failed", "execution-failed"],
      ["task.verification_failed", "verification-failed"],
      ["task.skipped", "skipped"],
    ] as const) {
      const value = running();
      value.run!.events.push({ type: event, taskId: "survey", runId: "fixture", timestamp: "" });
      expect(taskState(value, "survey")).toBe(expected);
    }
  });
});
describe("durable Agent Room controls", () => {
  it("keeps live task progress in run details while the registry shows configured agents", async () => {
    const value = running();
    Object.assign(value.workflows[0]!.tasks[1]!, { agentId: "oracle" });
    value.run!.events.push(
      {
        type: "task.succeeded",
        taskId: "survey",
        agentId: "oracle",
        runId: "fixture",
        timestamp: "",
      },
      {
        type: "task.started",
        taskId: "analyze",
        agentId: "oracle",
        runId: "fixture",
        timestamp: "",
      },
    );
    value.run!.taskDurations.analyze = 1250;
    harness(value);
    await screen.findByRole("main");
    fireEvent.click(screen.getByRole("button", { name: "Show run details" }));
    expect(document.querySelector(".run-task-list")?.textContent).toContain("analyzeExecuting");
    go("Agent Registry");
    expect(screen.getByRole("button", { name: "Edit ORACLE" })).toBeTruthy();
  });
  it("renders chronological real entries once across snapshot replacement and escapes untrusted text", async () => {
    const value = running();
    value.run!.room = [
      {
        sequence: 1,
        timestamp: "2026-12-20T12:00:00.000Z",
        kind: "message",
        role: "human",
        taskId: "survey",
        text: "Actual request",
        redacted: false,
      },
      {
        sequence: 2,
        timestamp: "2026-12-20T12:00:01.000Z",
        kind: "message",
        role: "agent",
        taskId: "survey",
        agentId: "oracle",
        text: "<script>untrusted()</script>",
        redacted: true,
      },
    ];
    const h = harness(value);
    await screen.findByText("Actual request");
    h.publish(value);
    h.publish(structuredClone(value));
    expect(
      [...document.querySelectorAll("[data-sequence]")].map((item) =>
        item.getAttribute("data-sequence"),
      ),
    ).toEqual(["1", "2"]);
    expect(screen.getAllByText("Actual request")).toHaveLength(1);
    expect(document.querySelector("script")).toBe(null);
    expect(screen.getByText("Redacted")).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "Conversation filter" }), {
      target: { value: "verification" },
    });
    expect(screen.getByText("No entries match this filter.")).toBeTruthy();
  });
  it("requires the explicit current boundary identifiers for continuation", async () => {
    const value = running();
    value.run!.id = "room-fixture";
    value.run!.boundary = { id: "boundary-fixture", taskId: "analyze" };
    const h = harness(value);
    await screen.findByRole("main");
    fireEvent.change(screen.getByLabelText("Continuation note (optional)"), {
      target: { value: "Continue without changing criteria" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue task" }));
    await waitFor(() =>
      expect(h.client.intervene).toHaveBeenCalledWith(
        "room-fixture",
        "boundary-fixture",
        "Continue without changing criteria",
      ),
    );
    expect(screen.queryByRole("button", { name: /Override/ })).toBe(null);
  });
  it("loads a saved run without starting execution and shows recovery provenance", async () => {
    const value = initial();
    value.history = [
      {
        id: "saved-room",
        workflowId: "atlas-survey",
        startedAt: "2026-12-20T12:00:00.000Z",
        status: "succeeded",
      },
    ];
    const h = harness(value);
    await screen.findByRole("main");
    go("Run History");
    fireEvent.change(screen.getByRole("combobox", { name: "Saved run" }), {
      target: { value: "saved-room" },
    });
    await waitFor(() => expect(h.client.select).toHaveBeenCalledWith("saved-room"));
    expect(h.client.start).not.toHaveBeenCalled();
    const recovered = running();
    recovered.run!.status = "succeeded";
    recovered.run!.recovered = true;
    h.publish(recovered);
    go("Agent Room");
    expect(screen.getByText(/Recovered from durable local history/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Continue task" })).toBe(null);
  });
  it("sends user configuration only through validation and keeps host policy out of editable grants", async () => {
    const h = harness();
    await screen.findByRole("main");
    const config = { agents: [], workflows: [] };
    go("Workflows");
    fireEvent.click(screen.getByRole("button", { name: "Advanced configuration" }));
    fireEvent.change(screen.getByLabelText("Agent and workflow configuration (JSON)"), {
      target: { value: JSON.stringify(config) },
    });
    fireEvent.click(screen.getByRole("button", { name: "Validate and save" }));
    await waitFor(() => expect(h.client.configure).toHaveBeenCalledWith(config));
    expect(screen.queryByText("Command Center")).toBe(null);
    expect(screen.queryByText("Mission control")).toBe(null);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Workflows");
  });
});

describe("persistent application navigation", () => {
  it("renders only the selected view, retains one active connection, and never restarts execution on navigation", async () => {
    const h = harness();
    await screen.findByRole("main");
    go("Workflows");
    fireEvent.click(screen.getByRole("button", { name: "Run workflow" }));
    await waitFor(() => expect(h.client.start).toHaveBeenCalledTimes(1));
    h.publish(running());
    for (const name of [
      "Agent Registry",
      "Workspace",
      "Changes",
      "Git",
      "Preview",
      "Verification",
      "Logs",
      "Settings",
      "Agent Room",
    ]) {
      go(name);
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(name);
      expect(screen.queryByRole("button", { name: "Run workflow" })).toBe(null);
      expect(screen.getByRole("link", { name }).getAttribute("aria-current")).toBe("page");
      expect(document.activeElement).toBe(screen.getByRole("main"));
    }
    expect(h.client.connect).toHaveBeenCalledTimes(1);
    expect(h.client.start).toHaveBeenCalledTimes(1);
    expect(vi.mocked(h.client.connect).mock.calls[0]![0].aborted).toBe(false);
  });
  it("supports deep links and real browser back/forward without dispatching any work", async () => {
    window.history.replaceState(null, "", "#/verification");
    const h = harness();
    await screen.findByRole("heading", { level: 1, name: "Verification" });
    go("Agent Registry");
    go("Settings");
    expect(window.location.hash).toBe("#/settings/appearance");
    act(() => window.history.back());
    await screen.findByRole("heading", { level: 1, name: "Agent Registry" });
    act(() => window.history.forward());
    await screen.findByRole("heading", { level: 1, name: "Settings" });
    expect(h.client.start).not.toHaveBeenCalled();
    expect(h.client.connect).toHaveBeenCalledTimes(1);
  });
  it("retains human-boundary notes, conversation filters, configuration drafts, and independent scroll positions", async () => {
    const value = running();
    value.run!.id = "fixture";
    value.run!.boundary = { id: "boundary", taskId: "analyze" };
    const h = harness(value);
    await screen.findByRole("main");
    fireEvent.change(screen.getByLabelText("Continuation note (optional)"), {
      target: { value: "Pending human review" },
    });
    fireEvent.change(screen.getByLabelText("Conversation filter"), {
      target: { value: "verification" },
    });
    const main = screen.getByRole("main");
    main.scrollTop = 240;
    fireEvent.scroll(main);
    go("Workflows");
    expect(main.scrollTop).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Advanced configuration" }));
    fireEvent.change(screen.getByLabelText("Agent and workflow configuration (JSON)"), {
      target: { value: '{"unfinished":true}' },
    });
    go("Agent Room");
    expect(main.scrollTop).toBe(240);
    expect((screen.getByLabelText("Continuation note (optional)") as HTMLInputElement).value).toBe(
      "Pending human review",
    );
    expect((screen.getByLabelText("Conversation filter") as HTMLSelectElement).value).toBe(
      "verification",
    );
    go("Workflows");
    expect(
      (screen.getByLabelText("Agent and workflow configuration (JSON)") as HTMLTextAreaElement)
        .value,
    ).toBe('{"unfinished":true}');
    expect(h.client.intervene).not.toHaveBeenCalled();
    expect(h.client.configure).not.toHaveBeenCalled();
  });
  it("reconnects explicitly from another view without starting or selecting a workflow", async () => {
    const connect = vi
      .fn<CenterClient["connect"]>()
      .mockRejectedValueOnce(new Error("Fixture disconnected"))
      .mockImplementation(async (signal, handler) => {
        handler(running());
        await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
      });
    const h = harness(initial(), { connect });
    await screen.findByRole("alert");
    go("Logs");
    fireEvent.click(screen.getByRole("button", { name: "Reconnect" }));
    await screen.findByRole("main");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Logs");
    expect(h.client.start).not.toHaveBeenCalled();
    expect(h.client.select).not.toHaveBeenCalled();
    expect(connect).toHaveBeenCalledTimes(2);
  });
});

it("treats unknown routes, including inherited object names, as Agent Room without executing work", async () => {
  window.history.replaceState(null, "", "#/constructor");
  const h = harness();
  await screen.findByRole("heading", { name: "Agent Room", level: 1 });
  expect(h.client.start).not.toHaveBeenCalled();
  expect(document.title).toBe("THALA · Agent Room");
});
