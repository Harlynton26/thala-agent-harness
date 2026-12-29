export interface ChangeInput {
  path: string;
  content: string;
}
export interface ProposedFile extends ChangeInput {
  before: string | null;
  baseVersion: string | null;
  baseIdentity: string | null;
  contentHash: string;
}
export interface ChangeProposal {
  id: string;
  workspaceId: string;
  workspaceFingerprint: string;
  author: { kind: "agent"; id: string };
  createdAt: string;
  files: ProposedFile[];
  digest: string;
}
export interface ChangeEvidence {
  path: string;
  expectedHash: string;
  observedHash: string | null;
  passed: boolean;
}
export interface ChangeView {
  proposal: ChangeProposal;
  status: "proposed" | "applied" | "reconciliation_required";
  evidence: ChangeEvidence[];
}
export interface GitInspection {
  status: "available" | "unavailable";
  text: string;
  truncated: boolean;
}
