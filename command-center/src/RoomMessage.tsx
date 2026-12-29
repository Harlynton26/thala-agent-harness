import type { RoomEntry } from "../server/contracts.js";

const readableText = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= 1200 &&
  !/```|<script|export (?:const|function)|import .*from /.test(value);

export function RoomMessage({ entry }: { entry: RoomEntry }) {
  let data: unknown;
  try {
    data = JSON.parse(entry.text);
  } catch {
    /* Plain recorded text. */
  }
  const object =
    data && typeof data === "object" && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : undefined;
  const files = Array.isArray(object?.files)
    ? object.files.filter(
        (file): file is { path: string } =>
          !!file && typeof file === "object" && typeof file.path === "string",
      )
    : [];
  const readable = object
    ? ["message", "summary", "model", "speed", "limitation"].flatMap((key) =>
        readableText(object[key]) ? [object[key] as string] : [],
      )
    : [];
  const plan =
    Array.isArray(object?.plan) &&
    object.plan.every(readableText) &&
    JSON.stringify(object.plan).length <= 1200
      ? (object.plan as string[])
      : [];
  const collapsed =
    (entry.role === "human" && entry.kind === "message") ||
    (data !== null && typeof data === "object") ||
    entry.text.length > 1200 ||
    /```|<script|export (?:const|function)|import .*from /.test(entry.text);
  if (!collapsed)
    return (
      <p className="recorded-message" style={{ whiteSpace: "pre-wrap" }}>
        {entry.text}
      </p>
    );
  return (
    <>
      {readable.map((text, index) => (
        <p key={index} style={{ whiteSpace: "pre-wrap" }}>
          {text}
        </p>
      ))}
      {plan.length > 0 && (
        <ol>
          {plan.map((text, index) => (
            <li key={index}>{text}</li>
          ))}
        </ol>
      )}
      <p>
        {files.length
          ? `Proposed files (${files.length})`
          : entry.role === "human" && entry.kind === "message"
            ? "Task instructions and approved context"
            : data !== undefined
              ? "Structured agent output"
              : "Extended message"}
      </p>
      {files.length > 0 && (
        <ul>
          {files.map((file, index) => (
            <li key={index}>
              <a href="#/workspace/changes">{file.path} — review in Changes</a>
            </li>
          ))}
        </ul>
      )}
      <details>
        <summary>Original message</summary>
        <pre>{entry.text}</pre>
      </details>
    </>
  );
}
