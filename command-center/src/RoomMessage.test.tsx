import { afterEach, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { RoomMessage } from "./RoomMessage.js";
import type { RoomEntry } from "../server/contracts.js";
afterEach(cleanup);
const entry = (text: string): RoomEntry => ({
  text,
  kind: "message",
  role: "agent",
  sequence: 1,
  timestamp: "2026-12-23T00:00:00Z",
  redacted: false,
});
it("shows plain actual messages without details", () => {
  render(<RoomMessage entry={entry("I found an invalid parameter case.")} />);
  expect(screen.getByText("I found an invalid parameter case.")).toBeTruthy();
  expect(document.querySelector("details")).toBeNull();
});
it("collapses proposal source, escapes untrusted paths and links to Changes while retaining original bytes", () => {
  const text = JSON.stringify({
    files: [{ path: "<script>bad</script>", content: "export const x=1;" }],
  });
  render(<RoomMessage entry={entry(text)} />);
  expect(document.querySelector("details")?.open).toBe(false);
  expect(screen.getByRole("link").getAttribute("href")).toBe("#/workspace/changes");
  expect(document.querySelector("pre")?.textContent).toBe(text);
  expect(document.querySelector("script")).toBeNull();
});
it("renders recorded architecture fields and plan without manufacturing conversation", () => {
  render(
    <RoomMessage
      entry={entry(
        JSON.stringify({
          model: "Analytical sinusoid",
          plan: ["Validate inputs", "Build controls"],
        }),
      )}
    />,
  );
  expect(screen.getByText("Analytical sinusoid")).toBeTruthy();
  expect(screen.getByText("Validate inputs")).toBeTruthy();
  expect(document.querySelector("details")?.open).toBe(false);
});
it("collapses lengthy prompts and preserves exact original", () => {
  const value = { ...entry("instructions ".repeat(200)), role: "human" as const };
  render(<RoomMessage entry={value} />);
  expect(document.querySelector("details")?.open).toBe(false);
  expect(document.querySelector("pre")?.textContent).toBe(value.text);
});
it("keeps short scalar replies readable rather than treating every number as a payload", () => {
  render(<RoomMessage entry={entry("42")} />);
  expect(screen.getByText("42")).toBeTruthy();
  expect(document.querySelector("details")).toBeNull();
});
