import { readFileSync } from "node:fs";

// Deliberately local, read-only fixture: no tools, provider, network, or credentials.
const request: unknown = JSON.parse(readFileSync(0, "utf8"));
if (
  !request ||
  typeof request !== "object" ||
  !("input" in request) ||
  typeof request.input !== "string"
) {
  process.exitCode = 1;
} else {
  const handoff =
    "handoff" in request && typeof request.handoff === "string" ? request.handoff : undefined;
  console.log(
    JSON.stringify({ text: handoff === undefined ? request.input : `Reviewed: ${handoff}` }),
  );
}
