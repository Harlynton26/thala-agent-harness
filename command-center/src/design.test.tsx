import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { App } from "./App.js";
import type { CenterClient } from "./api.js";
import type { Snapshot } from "../server/contracts.js";
afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});
function setup() {
  let receive!: (value: Snapshot) => void;
  const snapshot: Snapshot = {
    agents: [
      {
        id: "a",
        name: "Reviewer",
        role: "Review",
        glyph: "01",
        instructions: "Inspect the proposed source.",
        capabilities: ["text-output"],
      },
    ],
    workflows: [
      {
        id: "w",
        name: "Test plan",
        description: "Check an objective reference",
        tasks: [
          {
            id: "t",
            agentId: "a",
            instruction: "Inspect",
            input: "",
            acceptanceCriteria: [
              { id: "c", verifierId: "text.equals", description: "Exact receipt", expected: "OK" },
            ],
          },
        ],
      },
    ],
    run: {
      id: "run-1",
      workflowId: "w",
      mode: "offline",
      status: "running",
      startedAt: new Date().toISOString(),
      durationMs: 10,
      taskDurations: {},
      events: [{ type: "run.started", runId: "run-1", timestamp: "2026-12-20T12:00:00Z" }],
      room: [
        {
          sequence: 1,
          timestamp: "2026-12-20T12:00:00Z",
          kind: "message",
          role: "agent",
          text: "Actual candidate",
          redacted: false,
          agentId: "a",
        },
        {
          sequence: 2,
          timestamp: "2026-12-20T12:00:00Z",
          kind: "event",
          role: "engine",
          text: "RAW_INTERNAL_EVENT",
          redacted: false,
        },
        {
          sequence: 3,
          timestamp: "2026-12-20T12:00:00Z",
          kind: "handoff",
          role: "engine",
          text: "Actual handoff",
          redacted: false,
        },
      ],
    },
  };
  const client: CenterClient = {
    connect: vi.fn(async (signal, handler) => {
      receive = handler;
      handler(snapshot);
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
    }),
    start: vi.fn(),
    cancel: vi.fn(),
    select: vi.fn(),
    intervene: vi.fn(),
    configure: vi.fn(),
  };
  render(<App client={client} />);
  return { client, snapshot, publish: (value: Snapshot) => act(() => receive(value)) };
}
it("exposes exactly four primary destinations and contextual routes while preserving one active stream", async () => {
  const h = setup();
  await screen.findByRole("main");
  const primary = within(screen.getByRole("navigation", { name: "Navigation" }));
  expect(primary.getAllByRole("link").map((node) => node.textContent)).toEqual([
    "Workflows",
    "Agent Room",
    "Workspace",
    "Settings",
  ]);
  expect(screen.getByText("Actual candidate")).toBeTruthy();
  expect(screen.getByText("Actual handoff")).toBeTruthy();
  expect(screen.queryByText("RAW_INTERNAL_EVENT")).toBe(null);
  fireEvent.click(primary.getByRole("link", { name: "Workspace" }));
  expect(screen.getByRole("navigation", { name: "Workspace views" })).toBeTruthy();
  fireEvent.click(screen.getByRole("link", { name: "Git" }));
  expect(window.location.hash).toBe("#/workspace/git");
  expect(primary.getByRole("link", { name: "Workspace" }).getAttribute("aria-current")).toBe(
    "page",
  );
  expect(screen.queryByText("Actual candidate")).toBe(null);
  fireEvent.click(primary.getByRole("link", { name: "Agent Room" }));
  fireEvent.click(screen.getByRole("link", { name: "Logs" }));
  expect(screen.getByText(/run.started/)).toBeTruthy();
  expect(screen.queryByText("Actual candidate")).toBe(null);
  expect(h.client.connect).toHaveBeenCalledTimes(1);
  expect(h.client.start).not.toHaveBeenCalled();
  expect(h.client.cancel).not.toHaveBeenCalled();
});
it("keeps pending review reachable in Agent Room and permissions in their dedicated Settings view", async () => {
  const h = setup();
  await screen.findByRole("main");
  h.publish({ ...h.snapshot, run: { ...h.snapshot.run!, boundary: { id: "b", taskId: "t" } } });
  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  expect(screen.queryByRole("link", { name: /Review pending approval/ })).toBeNull();
  expect(screen.queryByLabelText("Selected run")).toBeNull();
  expect(screen.getByRole("button", { name: "Cancel run" })).toBeTruthy();
  fireEvent.click(screen.getByRole("link", { name: "Permissions and Execution" }));
  expect(screen.getByText(/Unconfigured. The host must install/)).toBeTruthy();
  fireEvent.click(screen.getByRole("link", { name: "Agent Room" }));
  expect(screen.getByRole("link", { name: /Review pending approval/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Continue task" })).toBeTruthy();
  expect(h.client.intervene).not.toHaveBeenCalled();
  expect(h.client.connect).toHaveBeenCalledTimes(1);
  expect(screen.queryByText("Local only")).toBeNull();
});
it("opens canonical nested verification deep links and restores them through back and forward", async () => {
  window.history.replaceState(null, "", "#/agent-room/verification");
  const h = setup();
  await screen.findByRole("heading", { level: 1, name: "Verification" });
  expect(screen.getByRole("link", { name: "Agent Room" }).getAttribute("aria-current")).toBe(
    "page",
  );
  fireEvent.click(screen.getByRole("link", { name: "Agent Registry" }));
  act(() => window.history.back());
  await screen.findByRole("heading", { level: 1, name: "Verification" });
  act(() => window.history.forward());
  await screen.findByRole("heading", { level: 1, name: "Agent Registry" });
  expect(h.client.start).not.toHaveBeenCalled();
});
