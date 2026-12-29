import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LocalAreas, safePreviewOrigin } from "./LocalAreas.js";
import type { LocalClient } from "./api.js";
import type { LocalStatus, WorkspaceFile, WorkspaceListing } from "../server/local-contracts.js";
afterEach(cleanup);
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
function client(initial = status()): LocalClient {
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
it("shows approved path and lazy folder navigation with a read-only, escaped source viewer", async () => {
  const api = client();
  render(<LocalAreas client={api} connected />);
  await screen.findByText("C:/approved/project");
  fireEvent.click(await screen.findByRole("button", { name: "src" }));
  fireEvent.click(await screen.findByRole("button", { name: "hello.ts" }));
  const source = await screen.findByLabelText("File contents");
  expect(source.tagName).toBe("PRE");
  expect(source.textContent).toContain("<script>not HTML</script>");
  expect(document.querySelector("script")).toBe(null);
  expect(api.read).toHaveBeenCalledWith("src/hello.ts");
  expect(screen.queryByRole("button", { name: /Save file/ })).toBe(null);
});
it("connects only chosen approval identifiers and persists selection through the server API", async () => {
  const state = status();
  state.workspace = { id: null, path: null, status: "disconnected" };
  state.preview = { id: null, origin: null, status: "disconnected", embedding: "unknown" };
  const api = client(state);
  render(<LocalAreas client={api} connected />);
  await screen.findByRole("option", { name: "Approved project" });
  fireEvent.click(screen.getByRole("button", { name: "Connect workspace" }));
  await waitFor(() => expect(api.connectWorkspace).toHaveBeenCalledWith("project"));
  expect(screen.getByRole("combobox", { name: "Approved project" })).toBeTruthy();
  expect(screen.queryByPlaceholderText("Absolute path")).toBe(null);
});
it("keeps unavailable preview separate from embedding and recovers only on explicit refresh", async () => {
  const state = status();
  state.preview.status = "unavailable";
  const api = client(state);
  render(<LocalAreas client={api} connected />);
  await screen.findByText(/The approved server is unavailable/);
  expect(screen.queryByTitle("Approved application preview")).toBe(null);
  fireEvent.click(screen.getByRole("button", { name: "Refresh preview" }));
  const frame = await screen.findByTitle("Approved application preview");
  expect(frame.getAttribute("src")).toBe("http://127.0.0.1:54321");
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts allow-same-origin");
  expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
  expect(api.checkPreview).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Mobile" }));
  expect(screen.getByTestId("preview-screen").className).toContain("mobile");
  fireEvent.click(screen.getByRole("button", { name: "Desktop" }));
  expect(screen.getByTestId("preview-screen").className).toContain("desktop");
  const open = screen.getByRole("link", { name: /Open in Browser/ });
  expect(open.getAttribute("href")).toBe("http://127.0.0.1:54321");
  expect(open.getAttribute("rel")).toContain("noopener");
});
it("respects app framing refusal without removing its security policy", async () => {
  const state = status();
  state.preview.status = "available";
  state.preview.embedding = "blocked";
  render(<LocalAreas client={client(state)} connected />);
  await screen.findByText(/application disallows embedding/);
  expect(screen.queryByTitle("Approved application preview")).toBe(null);
  expect(screen.getByRole("link", { name: /Open in Browser/ })).toBeTruthy();
});
it("rejects remote or malformed frame origins even in an unexpected status payload", async () => {
  for (const origin of [
    "https://example.com",
    "javascript:alert(1)",
    "http://127.0.0.1:54321/path",
    "http://127.0.0.1:65536",
  ])
    expect(safePreviewOrigin(origin)).toBe(false);
  const state = status();
  state.previews = [{ ...state.previews[0]!, origin: "https://example.com" }];
  state.preview.origin = "https://example.com";
  state.preview.status = "available";
  render(<LocalAreas client={client(state)} connected />);
  await screen.findByText("C:/approved/project");
  expect(screen.queryByTitle("Approved application preview")).toBe(null);
  expect(screen.queryByRole("link", { name: /Open in Browser/ })).toBe(null);
});
it("ignores late file responses after disconnect and reloads selection on reconnection", async () => {
  const api = client();
  let settle!: (value: WorkspaceFile) => void;
  vi.mocked(api.read).mockImplementation(
    () =>
      new Promise((resolve) => {
        settle = resolve;
      }),
  );
  const view = render(<LocalAreas client={api} connected />);
  fireEvent.click(await screen.findByRole("button", { name: "src" }));
  fireEvent.click(await screen.findByRole("button", { name: "hello.ts" }));
  await waitFor(() => expect(api.read).toHaveBeenCalledTimes(1));
  view.rerender(<LocalAreas client={api} connected={false} />);
  settle({
    path: "src/hello.ts",
    text: "Late response must not be shown",
    bytes: 30,
    redacted: false,
  });
  await waitFor(() => expect(screen.queryByText("Late response must not be shown")).toBe(null));
  expect(screen.getByRole("button", { name: "Connect workspace" }).hasAttribute("disabled")).toBe(
    true,
  );
  view.rerender(<LocalAreas client={api} connected />);
  await waitFor(() => expect(api.status).toHaveBeenCalledTimes(2));
  await screen.findByRole("button", { name: "src" });
});
it("labels redacted content and explicit partial listings", async () => {
  const api = client();
  vi.mocked(api.list).mockResolvedValue({
    path: "",
    entries: [{ name: "sample.ts", path: "sample.ts", kind: "file", supported: true }],
    truncated: true,
  });
  vi.mocked(api.read).mockResolvedValue({
    path: "sample.ts",
    text: "[REDACTED]",
    bytes: 100,
    redacted: true,
  });
  render(<LocalAreas client={api} connected />);
  fireEvent.click(await screen.findByRole("button", { name: "sample.ts" }));
  await screen.findByText("[REDACTED]");
  expect(screen.getByText(/Sensitive values redacted/)).toBeTruthy();
  expect(screen.getByText(/folder listing is truncated/)).toBeTruthy();
});
it("a rejected availability check removes a stale frame rather than continuing to claim availability", async () => {
  const state = status();
  state.preview.status = "available";
  const api = client(state);
  vi.mocked(api.checkPreview).mockRejectedValue(
    new Error("Fixture approval or connection changed"),
  );
  render(<LocalAreas client={api} connected />);
  await screen.findByTitle("Approved application preview");
  fireEvent.click(screen.getByRole("button", { name: "Refresh preview" }));
  await screen.findByRole("alert");
  expect(screen.queryByTitle("Approved application preview")).toBe(null);
  expect(screen.getByText(/The approved server is unavailable/)).toBeTruthy();
});
