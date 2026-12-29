import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { App } from "./App.js";
import type { CenterClient, GitClient, LocalClient, ChangesClient } from "./api.js";
import type { ChangeView } from "../server/change-contracts.js";
import type { Snapshot } from "../server/contracts.js";
import type { GitActionView, GitState } from "../server/git-contracts.js";
import type { LocalStatus, WorkspaceListing } from "../server/local-contracts.js";
afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});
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
  return {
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
}
function state(): GitState {
  return {
    available: true,
    reason: "",
    workspaceId: "project",
    fingerprint: "a".repeat(64),
    branch: "main",
    head: "b".repeat(40),
    files: [
      {
        path: "one.ts",
        index: " ",
        worktree: "M",
        canStage: true,
        staged: false,
        version: "c".repeat(64),
        identity: "d".repeat(64),
        mode: "100644",
        content: "safe\n",
        stagedObject: null,
        stagedDiff: "",
        unstagedDiff: "- before\n+ <script>not executed</script>\n",
      },
    ],
    remotes: [
      {
        name: "origin",
        fetch: "https://github.com/example/project.git",
        push: "https://github.com/example/project.git",
        permitted: true,
      },
    ],
    stagedDiff: "",
    blockedStaged: 0,
    omitted: 0,
    localActions: true,
    author: { name: "Fixture", email: "fixture@example.invalid" },
    reconciliationRequired: false,
  };
}
function review(kind: "stage" | "commit" | "push"): GitActionView {
  return {
    action: {
      id: "fixture-action",
      kind,
      workspaceId: "project",
      fingerprint: "a".repeat(64),
      createdAt: "2026-12-20T00:00:00Z",
      expiresAt: "2026-12-20T00:05:00Z",
      paths: kind === "stage" ? ["one.ts"] : [],
      message: kind === "commit" ? "Reviewed fixture commit" : "",
      stagedDiff: "- before\n+ after\n",
      branch: "main",
      commit: "b".repeat(40),
      destination: kind === "push" ? state().remotes[0]! : null,
      author: state().author,
      digest: "e".repeat(64),
    },
    status: "prepared",
    evidence: "",
  };
}
function client(initial = state()): GitClient {
  return {
    state: vi.fn(async () => initial),
    actions: vi.fn(async () => []),
    prepare: vi.fn(async (kind) => review(kind)),
    approve: vi.fn(async () => ({
      ...review("stage"),
      status: "completed" as const,
      evidence: "Exact bytes independently observed",
    })),
  };
}
function status(): LocalStatus {
  return {
    workspaces: [{ id: "project", name: "Approved project", path: "C:/approved/project" }],
    previews: [
      {
        id: "app",
        name: "Approved fixture",
        workspaceId: "project",
        origin: "http://127.0.0.1:54321",
      },
    ],
    workspace: { id: "project", path: "C:/approved/project", status: "connected" },
    preview: {
      id: "app",
      origin: "http://127.0.0.1:54321",
      status: "unchecked",
      embedding: "unknown",
    },
  };
}
function localClient(initial = status()): LocalClient {
  return {
    status: vi.fn(async () => structuredClone(initial)),
    connectWorkspace: vi.fn(async () => status()),
    disconnectWorkspace: vi.fn(
      async () =>
        ({
          ...status(),
          workspace: { id: null, path: null, status: "disconnected" },
        }) as LocalStatus,
    ),
    list: vi.fn(
      async (path: string): Promise<WorkspaceListing> =>
        path === ""
          ? {
              path,
              entries: [{ name: "src", path: "src", kind: "directory", supported: false }],
              truncated: false,
            }
          : {
              path,
              entries: [{ name: "hello.ts", path: "src/hello.ts", kind: "file", supported: true }],
              truncated: false,
            },
    ),
    read: vi.fn(async (path) => ({
      path,
      text: 'export const test = "<script>not HTML</script>";',
      bytes: 42,
      redacted: false,
    })),
    connectPreview: vi.fn(
      async () =>
        ({ ...status(), preview: { ...status().preview, status: "available" } }) as LocalStatus,
    ),
    disconnectPreview: vi.fn(
      async () =>
        ({
          ...status(),
          preview: { id: null, origin: null, status: "disconnected", embedding: "unknown" },
        }) as LocalStatus,
    ),
    checkPreview: vi.fn(
      async () =>
        ({ ...status(), preview: { ...status().preview, status: "available" } }) as LocalStatus,
    ),
  };
}

function shell(additions: Partial<CenterClient>) {
  const api: CenterClient = {
    connect: vi.fn(async (signal, receive) => {
      receive(initial());
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
    }),
    start: vi.fn(),
    cancel: vi.fn(),
    configure: vi.fn(),
    intervene: vi.fn(),
    select: vi.fn(),
    ...additions,
  };
  render(<App client={api} />);
  return api;
}
it("preserves exact pending Git approval and its checkbox across navigation without granting authority", async () => {
  const git = client();
  shell({ git });
  go("Git");
  fireEvent.click(await screen.findByRole("checkbox", { name: "Stage one.ts" }));
  fireEvent.click(screen.getByRole("button", { name: "Review selected staging" }));
  fireEvent.click(await screen.findByRole("checkbox", { name: /I approve this exact stage/ }));
  go("Settings");
  expect(screen.queryByLabelText("Git action diff")).toBe(null);
  go("Git");
  expect(
    (screen.getByRole("checkbox", { name: /I approve this exact stage/ }) as HTMLInputElement)
      .checked,
  ).toBe(true);
  expect(
    (screen.getByRole("button", { name: "Approve staging selected files" }) as HTMLButtonElement)
      .disabled,
  ).toBe(false);
  expect(git.approve).not.toHaveBeenCalled();
  expect(git.prepare).toHaveBeenCalledTimes(1);
  expect(git.state).toHaveBeenCalledTimes(1);
});
it("accepts a pending review response while its view is absent but requires explicit approval on return", async () => {
  const git = client();
  let settle!: (value: GitActionView) => void;
  vi.mocked(git.prepare).mockImplementation(
    () =>
      new Promise((resolve) => {
        settle = resolve;
      }),
  );
  shell({ git });
  go("Git");
  fireEvent.click(await screen.findByRole("checkbox", { name: "Stage one.ts" }));
  fireEvent.click(screen.getByRole("button", { name: "Review selected staging" }));
  go("Agent Room");
  await act(async () => settle(review("stage")));
  go("Git");
  expect(
    (screen.getByRole("button", { name: "Approve staging selected files" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  expect(git.approve).not.toHaveBeenCalled();
  expect(git.prepare).toHaveBeenCalledTimes(1);
});
it("preserves expanded folders, selected file and preview viewport without reconnecting or probing", async () => {
  const local = localClient();
  const api = shell({ local });
  go("Workspace");
  fireEvent.click(await screen.findByRole("button", { name: "src" }));
  fireEvent.click(await screen.findByRole("button", { name: "hello.ts" }));
  await screen.findByLabelText("File contents");
  go("Preview");
  fireEvent.click(screen.getByRole("button", { name: "Mobile" }));
  go("Workspace");
  expect(screen.getByLabelText("File contents").textContent).toContain("export const test");
  expect(screen.getByRole("button", { name: "src" }).getAttribute("aria-expanded")).toBe("true");
  go("Preview");
  expect(screen.getByRole("button", { name: "Mobile" }).getAttribute("aria-pressed")).toBe("true");
  await waitFor(() => expect(local.status).toHaveBeenCalledTimes(1));
  expect(local.connectWorkspace).not.toHaveBeenCalled();
  expect(local.connectPreview).not.toHaveBeenCalled();
  expect(local.checkPreview).not.toHaveBeenCalled();
  expect(api.connect).toHaveBeenCalledTimes(1);
});

function view(): ChangeView {
  return {
    proposal: {
      id: "proposal-one",
      digest: "a".repeat(64),
      workspaceId: "fixture",
      workspaceFingerprint: "b".repeat(64),
      author: { kind: "agent", id: "offline-proposer" },
      createdAt: "2026-12-20T00:00:00.000Z",
      files: [
        {
          path: "src/test.ts",
          before: "old\n",
          content: "<script>untrusted()</script>\n",
          baseVersion: "c".repeat(64),
          baseIdentity: "f".repeat(64),
          contentHash: "d".repeat(64),
        },
      ],
    },
    status: "proposed",
    evidence: [],
  };
}
function changesClient(items = [view()]): ChangesClient {
  return {
    list: vi.fn(async () => structuredClone(items)),
    offline: vi.fn(async () => view()),
    apply: vi.fn(async () => ({
      ...view(),
      status: "applied" as const,
      evidence: [
        {
          path: "src/test.ts",
          expectedHash: "d".repeat(64),
          observedHash: "d".repeat(64),
          passed: true,
        },
      ],
    })),
    gitStatus: vi.fn(async () => ({
      status: "available" as const,
      text: " M src/test.ts",
      truncated: false,
    })),
    gitDiff: vi.fn(async () => ({
      status: "available" as const,
      text: "+ proposed",
      truncated: false,
    })),
  };
}

it("keeps a reviewed change proposal pending through route changes without applying it", async () => {
  const changes = changesClient();
  shell({ changes });
  go("Changes");
  fireEvent.click(await screen.findByRole("checkbox"));
  go("Preview");
  go("Changes");
  expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
  expect(
    (
      screen.getByRole("button", {
        name: "Approve and apply reviewed changes",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(false);
  expect(changes.list).toHaveBeenCalledTimes(1);
  expect(changes.apply).not.toHaveBeenCalled();
});
