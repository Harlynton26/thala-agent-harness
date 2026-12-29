import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Changes, ChangesView, useChangesController, readableDiff } from "./Changes.js";
import type { ChangesClient } from "./api.js";
import type { ChangeView } from "../server/change-contracts.js";
afterEach(cleanup);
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
function client(items = [view()]): ChangesClient {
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
it("requires explicit review and sends exact digest and ordered paths; renders untrusted diff as text", async () => {
  const api = client();
  render(<Changes client={api} connected />);
  const approval = await screen.findByRole("button", {
    name: "Approve and apply reviewed changes",
  });
  expect((approval as HTMLButtonElement).disabled).toBe(true);
  expect((await screen.findByLabelText("Proposed diff src/test.ts")).textContent).toContain(
    "<script>untrusted()</script>",
  );
  expect(document.querySelector("script")).toBe(null);
  expect(api.apply).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(approval);
  await screen.findByText("Exact bytes verified", { exact: false });
  expect(api.apply).toHaveBeenCalledWith("proposal-one", "a".repeat(64), ["src/test.ts"]);
  expect(screen.queryByRole("checkbox")).toBe(null);
});
it("invalidates approval when proposals reload or selection changes and refuses ambiguous applications", async () => {
  const second = view();
  second.proposal.id = "proposal-two";
  second.proposal.digest = "e".repeat(64);
  const api = client([view(), second]);
  render(<Changes client={api} connected />);
  await screen.findByRole("checkbox");
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.change(screen.getByRole("combobox", { name: "Proposal" }), {
    target: { value: "proposal-two" },
  });
  expect(
    (
      screen.getByRole("button", {
        name: "Approve and apply reviewed changes",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Reload proposals" }));
  await waitFor(() =>
    expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false),
  );
  const ambiguous = view();
  ambiguous.status = "reconciliation_required";
  cleanup();
  render(<Changes client={client([ambiguous])} connected />);
  await screen.findByText("reconciliation_required");
  expect(screen.queryByRole("button", { name: "Approve and apply reviewed changes" })).toBe(null);
});
it("offline proposal generation never applies and read-only Git uses fixed API methods", async () => {
  const api = client();
  render(<Changes client={api} connected />);
  await screen.findByRole("checkbox");
  fireEvent.click(screen.getByRole("button", { name: "Run offline proposal agent" }));
  await waitFor(() => expect(api.offline).toHaveBeenCalledOnce());
  expect(api.apply).not.toHaveBeenCalled();
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Read Git status" }) as HTMLButtonElement).disabled,
    ).toBe(false),
  );
  fireEvent.click(screen.getByRole("button", { name: "Read Git status" }));
  await screen.findByLabelText("Git inspection");
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Read Git status" }) as HTMLButtonElement).disabled,
    ).toBe(false),
  );
  fireEvent.change(screen.getByLabelText("Relative source file"), {
    target: { value: "src/test.ts" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Read Git diff" }));
  await waitFor(() => expect(api.gitDiff).toHaveBeenCalledWith("src/test.ts"));
});
it("reports conflicts and clears approval on reconnect; late list responses cannot restore old approval", async () => {
  const api = client();
  api.apply = vi.fn(async () => {
    throw new Error("stale");
  });
  const rendered = render(<Changes client={api} connected />);
  await screen.findByRole("checkbox");
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Approve and apply reviewed changes" }));
  await screen.findByRole("alert");
  rendered.rerender(<Changes client={api} connected={false} />);
  expect(screen.queryByRole("checkbox")).toBe(null);
  rendered.rerender(<Changes client={api} connected />);
  await screen.findByRole("checkbox");
  expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
});
it("diff states additions/removals without color alone and preserves full-content access", () => {
  expect(readableDiff("a\nb\nc", "a\nx\nc")).toEqual([
    { kind: "context", text: "a" },
    { kind: "removed", text: "b" },
    { kind: "added", text: "x" },
    { kind: "context", text: "c" },
  ]);
  expect(readableDiff(null, "new")[0]).toEqual({ kind: "added", text: "new" });
});
it("ignores a late offline-agent response after disconnect without restoring an actionable proposal", async () => {
  const api = client();
  let finish!: (value: ChangeView) => void;
  api.offline = vi.fn(
    () =>
      new Promise<ChangeView>((resolve) => {
        finish = resolve;
      }),
  );
  const rendered = render(<Changes client={api} connected />);
  await screen.findByRole("checkbox");
  fireEvent.click(screen.getByRole("button", { name: "Run offline proposal agent" }));
  rendered.rerender(<Changes client={api} connected={false} />);
  finish(view());
  await waitFor(() => expect(screen.queryByRole("checkbox")).toBe(null));
  expect(api.apply).not.toHaveBeenCalled();
  expect(api.list).toHaveBeenCalledTimes(1);
});

it("does not repeat a development proposal in general history and does not apply or remove its durable record", async () => {
  const api = client();
  function OtherProposals() {
    const controller = useChangesController({ client: api, connected: true });
    return <ChangesView controller={controller} omitProposalId="proposal-one" />;
  }
  render(<OtherProposals />);
  await waitFor(() => expect(api.list).toHaveBeenCalledOnce());
  expect(screen.queryByLabelText("Proposed diff src/test.ts")).toBe(null);
  expect(screen.queryByRole("checkbox")).toBe(null);
  expect(screen.getByText("No other proposals in the connected workspace.")).toBeTruthy();
  expect(api.apply).not.toHaveBeenCalled();
  expect((await api.list())[0]!.proposal.id).toBe("proposal-one");
});
