export interface WorkspaceApproval {
  readonly id: string;
  readonly name: string;
  readonly path: string;
}
export interface PreviewApproval {
  readonly id: string;
  readonly name: string;
  readonly workspaceId: string;
  readonly origin: string;
}
export interface LocalApprovals {
  readonly workspaces: readonly WorkspaceApproval[];
  readonly previews: readonly PreviewApproval[];
}
export interface LocalStatus {
  workspaces: readonly WorkspaceApproval[];
  previews: readonly PreviewApproval[];
  workspace: {
    id: string | null;
    path: string | null;
    status: "disconnected" | "connected" | "unavailable" | "approval-required";
  };
  preview: {
    id: string | null;
    origin: string | null;
    status:
      | "disconnected"
      | "unchecked"
      | "available"
      | "unavailable"
      | "redirected"
      | "approval-required";
    embedding: "unknown" | "blocked" | "policy-controlled";
    httpStatus?: number;
  };
}
export interface WorkspaceEntry {
  name: string;
  path: string;
  kind: "directory" | "file";
  supported: boolean;
}
export interface WorkspaceListing {
  path: string;
  entries: readonly WorkspaceEntry[];
  truncated: boolean;
}
export interface WorkspaceFile {
  path: string;
  text: string;
  bytes: number;
  redacted: boolean;
}
