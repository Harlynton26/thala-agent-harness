import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App } from "./App.js";
import type { CenterClient, DevelopmentClient } from "./api.js";
import type { Snapshot } from "../server/contracts.js";
import type { DevelopmentRun, DevelopmentStatus } from "../server/development-contracts.js";
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
});
function plan(phase: DevelopmentRun["phase"] = "prepared"): DevelopmentRun {
  return {
    id: "scope-fixture",
    digest: "scope-digest",
    createdAt: "2026-12-20T00:00:00Z",
    workspaceId: "project",
    workspacePath: "C:/fixture/project",
    workspaceIdentity: "root-identity",
    request: {
      workflowId: "offline-development",
      proposalTaskId: "develop",
      reviewTaskId: "review",
      sourcePaths: ["answer.mjs"],
      checkId: "answer",
      limits: { maxRequests: 4, maxOutputTokens: 1024, runTimeoutMs: 10000, taskTimeoutMs: 3000 },
    },
    configuration: { agents: [], workflows: [] },
    sources: [{ path: "answer.mjs", version: "a".repeat(64), bytes: 25 }],
    verifierSources: [],
    mode: "offline",
    connections: [{ id: "offline-echo", provider: "offline", model: "fixture" }],
    phase,
    requestsUsed: 0,
  };
}
function proposed(): DevelopmentRun {
  const run = plan("awaiting_changes");
  run.proposal = {
    proposal: {
      id: "proposal",
      digest: "proposal-digest",
      workspaceId: "project",
      workspaceFingerprint: "root-identity",
      author: { id: "oracle", kind: "agent" },
      createdAt: run.createdAt,
      files: [
        {
          path: "answer.mjs",
          before: "export const answer=41;",
          content: "<script>untrusted()</script>",
          baseVersion: "a".repeat(64),
          baseIdentity: "identity",
          contentHash: "b".repeat(64),
        },
      ],
    },
    status: "proposed",
    evidence: [],
  };
  return run;
}
function harness(initial = plan()) {
  let current = initial,
    disconnect!: (error: Error) => void;
  const status = (): DevelopmentStatus => ({
    current: structuredClone(current),
    history: [{ id: current.id, phase: current.phase, workspaceId: current.workspaceId }],
    checks: [{ id: "answer", name: "Independent answer check" }],
    connections: [],
  });
  const development: DevelopmentClient = {
    status: vi.fn(async () => status()),
    prepare: vi.fn(async () => status()),
    start: vi.fn(async () => {
      current = { ...current, phase: "executing" };
      return status();
    }),
    apply: vi.fn(async () => {
      current = { ...current, phase: "awaiting_verification" };
      return status();
    }),
    review: vi.fn(async () => {
      current = {
        ...current,
        phase: "awaiting_verification",
        review: {
          digest: "execution-digest",
          workingDirectory: current.workspacePath,
          command: { executable: "C:/host/node.exe", args: ["check.cjs"], timeoutMs: 2000 },
          files: current.sources,
          expectedStdout: "FUNCTIONAL_OK\n",
        },
      };
      return status();
    }),
    verify: vi.fn(async () => {
      current = { ...current, phase: "verifying" };
      return status();
    }),
    cancel: vi.fn(async () => {
      current = { ...current, phase: "cancelled" };
      return status();
    }),
    select: vi.fn(async () => status()),
  };
  const snapshot: Snapshot = {
    agents: [],
    workflows: [{ id: "atlas-survey", name: "Configured workflow", description: "", tasks: [] }],
    run: null,
  };
  const client: CenterClient = {
    development,
    connect: vi.fn(async (signal, handler) => {
      handler(snapshot);
      await new Promise<void>((resolve, reject) => {
        disconnect = reject;
        signal.addEventListener("abort", () => resolve(), { once: true });
      });
    }),
    start: vi.fn(),
    cancel: vi.fn(),
    configure: vi.fn(),
    intervene: vi.fn(),
    select: vi.fn(),
  };
  render(<App client={client} />);
  return {
    client,
    development,
    disconnect: (error: Error) => act(() => disconnect(error)),
    set: (value: DevelopmentRun) => {
      current = value;
      return status();
    },
  };
}
function go(name: string) {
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
it("retains exact scope approval and form settings across navigation without dispatch or new subscriptions", async () => {
  const h = harness();
  go("Workflows");
  await screen.findByText(/Offline simulation scope/);
  fireEvent.change(screen.getByLabelText("Source paths (one relative path per line)"), {
    target: { value: "answer.mjs" },
  });
  fireEvent.click(screen.getByLabelText(/I approve this exact offline agent scope/));
  go("Agent Registry");
  go("Workflows");
  expect(
    (screen.getByLabelText(/I approve this exact offline agent scope/) as HTMLInputElement).checked,
  ).toBe(true);
  expect(
    (screen.getByLabelText("Source paths (one relative path per line)") as HTMLTextAreaElement)
      .value,
  ).toBe("answer.mjs");
  expect(h.development.start).not.toHaveBeenCalled();
  expect(h.client.start).not.toHaveBeenCalled();
  expect(h.client.connect).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Start approved agents" }));
  await waitFor(() =>
    expect(h.development.start).toHaveBeenCalledWith("scope-fixture", "scope-digest", false),
  );
});
it("retains pending change approval across views, escapes output, and requires a separate functional execution approval", async () => {
  const h = harness(proposed());
  go("Workflows");
  await screen.findByLabelText("Development diff answer.mjs");
  expect(document.querySelector("script")).toBe(null);
  fireEvent.click(screen.getByLabelText("I approve only these exact file paths and contents."));
  go("Logs");
  go("Workflows");
  expect(
    (
      screen.getByLabelText(
        "I approve only these exact file paths and contents.",
      ) as HTMLInputElement
    ).checked,
  ).toBe(true);
  expect(h.development.apply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Apply approved proposal" }));
  await waitFor(() =>
    expect(h.development.apply).toHaveBeenCalledWith(
      "scope-fixture",
      "scope-digest",
      "proposal-digest",
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "Prepare functional execution review" }));
  await screen.findByText("Separate project-code execution approval");
  expect(
    (screen.getByRole("button", { name: "Execute approved functional check" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  expect(h.development.verify).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByLabelText(/I separately authorize this exact project-code execution/),
  );
  go("Preview");
  go("Workflows");
  expect(
    (screen.getByRole("button", { name: "Execute approved functional check" }) as HTMLButtonElement)
      .disabled,
  ).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Execute approved functional check" }));
  await waitFor(() =>
    expect(h.development.verify).toHaveBeenCalledWith(
      "scope-fixture",
      "scope-digest",
      "execution-digest",
    ),
  );
});
it("records late start responses while another view is selected without applying a proposal or restarting the run", async () => {
  const h = harness();
  let settle!: (value: DevelopmentStatus) => void;
  vi.mocked(h.development.start).mockImplementation(
    () =>
      new Promise((resolve) => {
        settle = resolve;
      }),
  );
  go("Workflows");
  await screen.findByText(/Offline simulation scope/);
  fireEvent.click(screen.getByLabelText(/I approve this exact offline agent scope/));
  fireEvent.click(screen.getByRole("button", { name: "Start approved agents" }));
  go("Agent Room");
  await act(async () => settle(h.set(proposed())));
  go("Workflows");
  expect(screen.getByLabelText("Development diff answer.mjs")).toBeTruthy();
  expect(h.development.start).toHaveBeenCalledTimes(1);
  expect(h.development.apply).not.toHaveBeenCalled();
  expect(h.client.connect).toHaveBeenCalledTimes(1);
});
it("reconnection invalidates approval but preserves route and does not repeat a development action", async () => {
  const h = harness();
  go("Workflows");
  await screen.findByText(/Offline simulation scope/);
  fireEvent.click(screen.getByLabelText(/I approve this exact offline agent scope/));
  h.disconnect(new Error("Fixture disconnected"));
  await screen.findByRole("button", { name: "Reconnect" });
  go("Logs");
  go("Workflows");
  fireEvent.click(screen.getByRole("button", { name: "Reconnect" }));
  await screen.findByText(/Offline simulation scope/);
  expect(
    (screen.getByLabelText(/I approve this exact offline agent scope/) as HTMLInputElement).checked,
  ).toBe(false);
  expect(
    (screen.getByRole("button", { name: "Start approved agents" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  expect(h.development.start).not.toHaveBeenCalled();
  expect(h.client.connect).toHaveBeenCalledTimes(2);
});
it("requires the explicit live scope checkbox and labels a simulation separately from live execution", async () => {
  const live = {
    ...plan(),
    mode: "live" as const,
    connections: [{ id: "approved-api", provider: "openai-api", model: "explicit-model" }],
  };
  const h = harness(live);
  go("Workflows");
  await screen.findByText(/Live execution scope/);
  expect(
    (screen.getByRole("button", { name: "Start approved agents" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  fireEvent.click(screen.getByLabelText(/I approve this exact live provider data transmission/));
  fireEvent.click(screen.getByRole("button", { name: "Start approved agents" }));
  await waitFor(() =>
    expect(h.development.start).toHaveBeenCalledWith("scope-fixture", "scope-digest", true),
  );
});

it("an older status poll cannot restore a prepared scope after an authorized start", async () => {
  vi.useFakeTimers();
  const h = harness();
  go("Workflows");
  await act(async () => {});
  expect(screen.getByText(/Offline simulation scope/)).toBeTruthy();
  let settle!: (value: DevelopmentStatus) => void;
  vi.mocked(h.development.status).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        settle = resolve;
      }),
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  fireEvent.click(screen.getByLabelText(/I approve this exact offline agent scope/));
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Start approved agents" }));
  });
  await act(async () =>
    settle({
      current: plan(),
      history: [],
      checks: [{ id: "answer", name: "Independent answer check" }],
      connections: [],
    }),
  );
  expect(screen.queryByRole("button", { name: "Start approved agents" })).toBe(null);
  expect(
    screen.getByRole("heading", { name: "Offline simulation scope · executing" }),
  ).toBeTruthy();
  expect(h.development.start).toHaveBeenCalledTimes(1);
});

it("shares the exact development proposal approval between Workflows and Workspace Changes without applying on navigation", async () => {
  const h = harness(proposed());
  go("Workspace");
  go("Changes");
  await screen.findByLabelText(/I approve only these exact file paths/);
  expect(screen.getByRole("heading", { name: "Development proposal" })).toBeTruthy();
  fireEvent.click(screen.getByLabelText(/I approve only these exact file paths/));
  go("Workflows");
  expect(
    (screen.getByLabelText(/I approve only these exact file paths/) as HTMLInputElement).checked,
  ).toBe(true);
  go("Workspace");
  go("Changes");
  expect(
    (screen.getByLabelText(/I approve only these exact file paths/) as HTMLInputElement).checked,
  ).toBe(true);
  expect(h.development.apply).not.toHaveBeenCalled();
  expect(h.development.start).not.toHaveBeenCalled();
  expect(h.client.connect).toHaveBeenCalledTimes(1);
});

it("does not display another selected development scope as verification for an unrelated run", async () => {
  let handler!: (value: Snapshot) => void;
  const old = plan("verified");
  const development: DevelopmentClient = {
    status: vi.fn(async () => ({ current: old, history: [], checks: [], connections: [] })),
    prepare: vi.fn(),
    start: vi.fn(),
    apply: vi.fn(),
    review: vi.fn(),
    verify: vi.fn(),
    cancel: vi.fn(),
    select: vi.fn(),
  };
  const client: CenterClient = {
    development,
    connect: vi.fn(async (signal, receive) => {
      handler = receive;
      receive({ agents: [], workflows: [], run: null });
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
    }),
    start: vi.fn(),
    cancel: vi.fn(),
    configure: vi.fn(),
    intervene: vi.fn(),
    select: vi.fn(),
  };
  render(<App client={client} />);
  go("Workflows");
  await screen.findByText(/Offline simulation scope/);
  act(() =>
    handler({
      agents: [],
      workflows: [],
      run: {
        id: "unrelated-run",
        workflowId: "another-plan",
        status: "failed",
        startedAt: new Date().toISOString(),
        durationMs: 1,
        taskDurations: {},
        events: [],
      },
    }),
  );
  go("Agent Room");
  go("Verification");
  expect(screen.queryByRole("heading", { name: "Project functional verification" })).toBe(null);
  expect(screen.getByRole("heading", { name: "Task acceptance" })).toBeTruthy();
});

it("shows failed independent criteria despite a successful forged process receipt and preserves them through navigation", async () => {
  const run = plan("verification_failed");
  run.evidence = {
    passed: false,
    reason: "Independent host observation rejected the candidate.",
    durationMs: 10,
    execution: {
      kind: "subprocess",
      status: "succeeded",
      stdout: "FUNCTIONAL_OK\n",
      stderr: "",
      stdoutBytes: 14,
      stderrBytes: 0,
      stdoutTruncated: false,
      stderrTruncated: false,
      exitCode: 0,
      exitSignal: null,
      durationMs: 5,
      termination: "not_requested",
      terminationMode: "direct-child",
    },
    files: run.sources,
    reviewDigest: "execution-digest",
    verifier: "host.observed.v2",
    observations: [
      {
        id: "answer-source",
        path: "answer.mjs",
        referenceId: "host/answer-source-42/v1",
        expectedHash: "a".repeat(64),
        actualHash: "b".repeat(64),
        passed: false,
        reason: "Host bytes differ from the independent reference.",
        observer: "host.file-equals.v1",
      },
    ],
  };
  const h = harness(run);
  go("Workflows");
  await screen.findByText("Failed: answer.mjs");
  expect(screen.getByText("Host bytes differ from the independent reference.")).toBeTruthy();
  go("Settings");
  go("Workflows");
  expect(screen.getByText("Failed: answer.mjs")).toBeTruthy();
  expect(h.development.verify).not.toHaveBeenCalled();
  expect(h.development.start).not.toHaveBeenCalled();
});
