import { lstat, open, realpath } from "node:fs/promises";
import { isAbsolute, join, parse, relative, sep } from "node:path";
import { strictJson } from "../../dist/src/deterministic.js";
import type { GitPolicy } from "./git-contracts.js";
export const emptyGitPolicy: GitPolicy = {
  localWorkspaces: [],
  author: null,
  credentialHelper: null,
  destinations: [],
};
export const branchAllowed = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/.test(value) &&
  !value.includes("..") &&
  !value.includes("//") &&
  !value.split("/").some((part) => part.startsWith(".") || part.endsWith(".lock") || !part) &&
  !/[/.]$/.test(value);
const id = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z][a-z0-9-]{0,47}$/.test(value);
export function githubUrl(value: string): string | null {
  const match =
    /^https:\/\/github\.com\/([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9][A-Za-z0-9_.-]{0,99}?)(?:\.git)?$/.exec(
      value,
    );
  return match && ![".", ".."].includes(match[2]!)
    ? `https://github.com/${match[1]}/${match[2]}.git`
    : null;
}
export function validateGitPolicy(input: unknown): GitPolicy {
  const data = strictJson(JSON.stringify(input)) as GitPolicy;
  if (
    !data ||
    Object.keys(data).sort().join(",") !== "author,credentialHelper,destinations,localWorkspaces" ||
    !Array.isArray(data.localWorkspaces) ||
    data.localWorkspaces.length > 8 ||
    data.localWorkspaces.some((item) => !id(item)) ||
    !Array.isArray(data.destinations) ||
    data.destinations.length > 8
  )
    throw new Error("Invalid host Git policy");
  if (
    data.author !== null &&
    (!data.author ||
      Object.keys(data.author).sort().join(",") !== "email,name" ||
      typeof data.author.name !== "string" ||
      !data.author.name.trim() ||
      data.author.name.length > 100 ||
      /[<>\x00-\x1f\x7f]/.test(data.author.name) ||
      typeof data.author.email !== "string" ||
      !/^[A-Za-z0-9._+%-]+@[A-Za-z0-9.-]+$/.test(data.author.email) ||
      data.author.email.length > 200)
  )
    throw new Error("Invalid host commit identity");
  if (
    data.credentialHelper !== null &&
    (typeof data.credentialHelper !== "string" ||
      !isAbsolute(data.credentialHelper) ||
      !/^[A-Za-z0-9_./:\\-]+$/.test(data.credentialHelper) ||
      /\.(cmd|bat|ps1)$/i.test(data.credentialHelper))
  )
    throw new Error("Use an absolute native credential helper without shell characters or spaces");
  for (const item of data.destinations)
    if (
      !item ||
      Object.keys(item).sort().join(",") !== "branch,remote,repository,workspaceId" ||
      !id(item.workspaceId) ||
      !data.localWorkspaces.includes(item.workspaceId) ||
      !/^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(item.remote) ||
      !branchAllowed(item.branch) ||
      typeof item.repository !== "string" ||
      !githubUrl(`https://github.com/${item.repository}.git`)
    )
      throw new Error("Invalid host GitHub destination");
  if (data.credentialHelper !== null)
    data.credentialHelper = data.credentialHelper.replaceAll("\\", "/");
  return structuredClone(data);
}
/** No browser endpoint can read, write or expand this host-only policy. */
export async function loadGitPolicy(repository: string): Promise<GitPolicy> {
  const path = join(repository, ".state", "git-policy.json");
  try {
    let cursor = parse(path).root;
    for (const part of relative(cursor, path).split(sep)) {
      cursor = join(cursor, part);
      if ((await lstat(cursor)).isSymbolicLink()) throw new Error();
    }
    const stat = await lstat(path);
    if (
      !stat.isFile() ||
      stat.size > 16384 ||
      (await realpath(path)).toLowerCase() !== path.toLowerCase()
    )
      throw new Error();
    const file = await open(path, "r");
    try {
      const buffer = Buffer.alloc(16385);
      let length = 0;
      while (length < buffer.length) {
        const read = await file.read(buffer, length, buffer.length - length, length);
        if (!read.bytesRead) break;
        length += read.bytesRead;
      }
      if (length > 16384) throw new Error();
      return validateGitPolicy(
        strictJson(new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, length))),
      );
    } finally {
      await file.close();
    }
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT")
      return structuredClone(emptyGitPolicy);
    throw new Error("Host Git policy is invalid or unavailable; inspect it locally");
  }
}
