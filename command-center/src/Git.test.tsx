import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Git } from "./Git.js";
import type { GitClient } from "./api.js";
import type { GitActionView, GitState } from "../server/git-contracts.js";
afterEach(cleanup);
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
it("selects explicit files, shows exact staging review and requires a separate approval click", async () => {
  const api = client();
  render(<Git client={api} connected />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Stage one.ts" }));
  fireEvent.click(screen.getByRole("button", { name: "Review selected staging" }));
  await screen.findByLabelText("Git action diff");
  expect(api.prepare).toHaveBeenCalledWith("stage", {
    fingerprint: "a".repeat(64),
    paths: ["one.ts"],
  });
  const button = screen.getByRole("button", { name: "Approve staging selected files" });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  expect(api.approve).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox", { name: /I approve this exact stage/ }));
  fireEvent.click(button);
  await screen.findByText(/Exact bytes independently observed/);
  expect(api.approve).toHaveBeenCalledWith("fixture-action", "e".repeat(64));
});
it("binds a local commit to the displayed staged diff and message without automatically preparing a push", async () => {
  const initial = state();
  initial.stagedDiff = "- old\n+ new\n";
  initial.files[0]!.staged = true;
  const api = client(initial);
  render(<Git client={api} connected />);
  await screen.findByText("main");
  expect(screen.getByLabelText("Exact staged diff").textContent).toBe(initial.stagedDiff);
  fireEvent.change(screen.getByLabelText("Commit message"), {
    target: { value: "Reviewed fixture commit" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Review local commit" }));
  await screen.findByRole("button", { name: "Approve local commit" });
  expect(api.prepare).toHaveBeenCalledWith("commit", {
    fingerprint: initial.fingerprint,
    message: "Reviewed fixture commit",
  });
  expect(api.prepare).toHaveBeenCalledTimes(1);
  expect(api.approve).not.toHaveBeenCalled();
});
it("shows push destination, branch and exact commit with independent explicit push approval", async () => {
  const api = client();
  render(<Git client={api} connected />);
  await screen.findByRole("button", { name: "Review push separately" });
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Review push separately" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  fireEvent.click(screen.getByRole("button", { name: "Review push separately" }));
  const button = await screen.findByRole("button", { name: "Approve and push exact commit" });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByLabelText("Git action diff")).toBeTruthy();
  expect(document.querySelector(".git-review")?.textContent).toContain(
    "https://github.com/example/project.git",
  );
  expect(document.querySelector(".git-review")?.textContent).toContain("b".repeat(40));
  expect(api.approve).not.toHaveBeenCalled();
});
it("keeps non-Git workspaces usable and clearly disables unsupported or unresolved mutations", async () => {
  const initial = state();
  initial.available = false;
  initial.reason = "Local project has no Git repository";
  render(<Git client={client(initial)} connected />);
  await screen.findByText(initial.reason);
  expect(screen.queryByRole("button", { name: "Review local commit" })).toBe(null);
  cleanup();
  initial.available = true;
  initial.reconciliationRequired = true;
  render(<Git client={client(initial)} connected />);
  await screen.findByRole("alert");
  expect(
    (screen.getByRole("button", { name: "Review push separately" }) as HTMLButtonElement).disabled,
  ).toBe(true);
});
it("clears approval when message, selection or connection changes; untrusted output stays escaped", async () => {
  const api = client();
  const rendered = render(<Git client={api} connected />);
  fireEvent.click(await screen.findByRole("button", { name: "Inspect one.ts" }));
  expect(document.querySelector("script")).toBe(null);
  expect(screen.getByText("+ <script>not executed</script>", { exact: false })).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: "Stage one.ts" }));
  fireEvent.click(screen.getByRole("button", { name: "Review selected staging" }));
  await screen.findByLabelText("Git action diff");
  fireEvent.click(screen.getByRole("checkbox", { name: /I approve this exact stage/ }));
  fireEvent.change(screen.getByLabelText("Commit message"), { target: { value: "Changed input" } });
  expect(screen.queryByRole("button", { name: "Approve staging selected files" })).toBe(null);
  rendered.rerender(<Git client={api} connected={false} />);
  expect(api.approve).not.toHaveBeenCalled();
});
