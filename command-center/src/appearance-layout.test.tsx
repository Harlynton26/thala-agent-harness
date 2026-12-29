import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { App } from "./App.js";
import { appearanceKey } from "./appearance.js";
import type { CenterClient } from "./api.js";
beforeEach(() => {
  const values = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, String(value));
    },
    removeItem: (key) => {
      values.delete(key);
    },
    key: (index) => [...values.keys()][index] ?? null,
  };
  vi.stubGlobal("localStorage", storage);
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.appearance;
});
function mount() {
  const api: CenterClient = {
    connect: vi.fn(async (signal, receive) => {
      receive({
        agents: [{ id: "a", name: "Builder", role: "Developer", glyph: "01" }],
        workflows: [],
        run: {
          id: "recorded-run",
          mode: "offline",
          workflowId: "w",
          status: "running",
          startedAt: new Date().toISOString(),
          durationMs: 10,
          taskDurations: {},
          events: [],
          room: [
            {
              sequence: 1,
              kind: "message",
              role: "agent",
              text: "Actual recorded text",
              timestamp: "2026-12-20T12:00:00Z",
              redacted: false,
            },
          ],
        },
      });
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));
    }),
    start: vi.fn(),
    cancel: vi.fn(),
    select: vi.fn(),
    intervene: vi.fn(),
    configure: vi.fn(),
  };
  render(<App client={api} />);
  return api;
}
it("persists Light and Dark, preserves appearance through navigation and reload, and keeps the header free of operational indicators", async () => {
  const api = mount();
  await screen.findByText("Actual recorded text");
  const header = screen.getByRole("banner");
  expect(within(header).queryByText("OFFLINE SIMULATION")).toBe(null);
  expect(within(header).queryByText("Engine connected")).toBe(null);
  expect(within(header).queryByRole("status")).toBe(null);
  expect(screen.getByText("OFFLINE SIMULATION")).toBeTruthy();
  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  fireEvent.change(screen.getByLabelText("Appearance preference"), { target: { value: "light" } });
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(window.localStorage.getItem(appearanceKey)).toBe("light");
  fireEvent.click(screen.getByRole("link", { name: "Workflows" }));
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(api.start).not.toHaveBeenCalled();
  cleanup();
  mount();
  expect(document.documentElement.dataset.theme).toBe("light");
  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  fireEvent.change(screen.getByLabelText("Appearance preference"), { target: { value: "dark" } });
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(window.localStorage.getItem(appearanceKey)).toBe("dark");
});
it("System follows media changes and releases its listener; explicit preference ignores OS changes", async () => {
  window.localStorage.setItem(appearanceKey, "system");
  let callback: () => void = () => {};
  const media = {
    matches: false,
    addEventListener: vi.fn((_event: string, next: () => void) => {
      callback = next;
    }),
    removeEventListener: vi.fn(),
  };
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => media),
  );
  mount();
  expect(document.documentElement.dataset.theme).toBe("light");
  media.matches = true;
  act(() => callback());
  expect(document.documentElement.dataset.theme).toBe("dark");
  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  fireEvent.change(screen.getByLabelText("Appearance preference"), { target: { value: "light" } });
  media.matches = true;
  act(() => callback());
  expect(document.documentElement.dataset.theme).toBe("light");
  cleanup();
  expect(media.removeEventListener).toHaveBeenCalled();
});
it("invalid stored preference uses Light and storage failures are disclosed without disabling the session theme", async () => {
  window.localStorage.setItem(appearanceKey, "unsupported");
  mount();
  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  expect((screen.getByLabelText("Appearance preference") as HTMLSelectElement).value).toBe("light");
  const write = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
    throw Error("blocked");
  });
  fireEvent.change(screen.getByLabelText("Appearance preference"), { target: { value: "light" } });
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(screen.getByRole("alert").textContent).toContain("could not save");
  write.mockRestore();
});
it("retains independent panel widths and collapse state across navigation without dispatching or replacing messages", async () => {
  const api = mount();
  await screen.findByText("Actual recorded text");
  fireEvent.change(screen.getByLabelText("Participant panel width"), { target: { value: "300" } });
  fireEvent.click(screen.getByRole("button", { name: "Show run details" }));
  fireEvent.change(screen.getByLabelText("Run-detail panel width"), { target: { value: "320" } });
  fireEvent.click(screen.getByRole("button", { name: "Hide participants" }));
  expect(screen.queryByRole("complementary", { name: "Participants" })).toBe(null);
  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  fireEvent.click(screen.getByRole("link", { name: "Agent Room" }));
  expect(
    screen.getByRole("button", { name: "Show participants" }).getAttribute("aria-expanded"),
  ).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "Show participants" }));
  expect((screen.getByLabelText("Participant panel width") as HTMLInputElement).value).toBe("300");
  expect((screen.getByLabelText("Run-detail panel width") as HTMLInputElement).value).toBe("320");
  expect(screen.getAllByText("Actual recorded text")).toHaveLength(1);
  expect(api.connect).toHaveBeenCalledTimes(1);
  expect(api.start).not.toHaveBeenCalled();
  expect(api.cancel).not.toHaveBeenCalled();
});

it("defaults first-time users to Sea Glass even on a dark device without persisting an implicit choice", () => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  );
  mount();
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(window.localStorage.getItem(appearanceKey)).toBe(null);
  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  expect((screen.getByLabelText("Appearance preference") as HTMLSelectElement).value).toBe("light");
  fireEvent.change(screen.getByLabelText("Appearance preference"), { target: { value: "system" } });
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(window.localStorage.getItem(appearanceKey)).toBe("system");
  cleanup();
  mount();
  expect(document.documentElement.dataset.appearance).toBe("system");
  expect(document.documentElement.dataset.theme).toBe("dark");
});
it("unavailable storage falls back to Sea Glass without breaking rendering", () => {
  vi.spyOn(window.localStorage, "getItem").mockImplementation(() => {
    throw Error("blocked");
  });
  mount();
  expect(document.documentElement.dataset.theme).toBe("light");
});
