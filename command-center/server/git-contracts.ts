export interface GitFile {
  path: string;
  index: string;
  worktree: string;
  canStage: boolean;
  staged: boolean;
  version: string;
  identity: string | null;
  mode: string;
  content: string;
  stagedObject: string | null;
  stagedDiff: string;
  unstagedDiff: string;
}
export interface GitRemote {
  name: string;
  fetch: string;
  push: string;
  permitted: boolean;
}
export interface GitState {
  diagnostic?: "inspection_deadline" | "command_failed" | "review_required" | "review_limit";
  available: boolean;
  reason: string;
  workspaceId: string | null;
  fingerprint: string;
  branch: string | null;
  head: string | null;
  files: GitFile[];
  remotes: GitRemote[];
  stagedDiff: string;
  blockedStaged: number;
  omitted: number;
  localActions: boolean;
  author: { name: string; email: string } | null;
  reconciliationRequired: boolean;
}
export interface GitAction {
  id: string;
  kind: "stage" | "commit" | "push";
  workspaceId: string;
  fingerprint: string;
  createdAt: string;
  expiresAt: string;
  paths: string[];
  message: string;
  stagedDiff: string;
  branch: string;
  commit: string | null;
  destination: GitRemote | null;
  author: { name: string; email: string } | null;
  digest: string;
}
export interface GitActionView {
  action: GitAction;
  status: "prepared" | "completed" | "reconciliation_required" | "rejected";
  evidence: string;
}
export interface GitDestination {
  workspaceId: string;
  remote: string;
  repository: string;
  branch: string;
}
export interface GitPolicy {
  localWorkspaces: string[];
  author: { name: string; email: string } | null;
  credentialHelper: string | null;
  destinations: GitDestination[];
}
