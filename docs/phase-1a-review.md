# Repository inspection and Phase 0 review

This historical report describes the original `outputs/agent-harness` copy before reconciliation. Its no-remote/no-commit statements refer to that copy. See [the reconciliation review](reconciliation.md) for the current clone. Machine-specific absolute paths below have been replaced with workspace-relative descriptions.

## State inspected before Phase 1A changes

- The workspace root is not a Git repository.
- The actual local Git root is its `outputs/agent-harness` subdirectory.
- `.git/config` contains core settings only. `git remote -v` produces no entries. No remote points to the intended `Harlynton26/thala-agent-harness` repository.
- The local branch is an unborn `master`: there are no commits. All source, tests, documentation, and configuration files are untracked. Generated `dist/` and `node_modules/` are ignored.
- The package and lockfile named the project `independent-agent-harness`; the README used Independent Agent Harness. These did not match the official THALA name.

This mismatch was reported in chat before editing the implementation. Work continued in the existing local Git root. No files were moved, remotes changed, commits created, or GitHub publication performed. GitHub repository existence and access were not checked.

At the end of Phase 1A, local metadata used THALA and the npm package name `thala-agent-harness`. The intended GitHub URL was package metadata only; it did not configure a Git remote. The folder location and missing remote were unresolved in that original copy.

## Review findings

Every existing source file, the complete Phase 0 test file, demonstration, README, architecture document, license, package manifest and lockfile, TypeScript configuration, and ignore rules were read before implementation. The original suite was run: all 12 tests passed.

The passing tests established the mechanics of sequential orchestration, not reliable task verification:

1. `MockAgent.verify` accepted any nonempty response, including incorrect answers. Tasks contained no acceptance policy.
2. Verification belonged to the same agent object responsible for execution. The gate validated only a boolean and reason, so self-reported success could be accepted without independent checks or observations.
3. Execution errors, rejected verification, and verifier exceptions all became the same failed result without machine-readable classification.
4. Rejected verification details were reduced to an error string; there was no structured evidence contract or criterion-level report.
5. Existing tests covered truthy/missing verification fields but not absent evidence, incorrect nonempty answers, or a verifier separate from the agent.
6. Plan validation used `Array.map`, which skips sparse-array holes. Phase 1A uses `Array.from` to reject missing task and criterion entries during preflight.

Phase 1A replaces the nonempty fallback with mandatory caller-selected criteria and a separate verification engine. It preserves sequential assignment, explicit handoffs, fail-fast task behavior, model adapters, mock execution, structured logging, and provider/UI independence. Public API changes and trust limitations are documented in the README and architecture document.

## Phase 1A validation

- `npm run typecheck`: passed with strict TypeScript settings.
- `npm test`: 39 tests passed, zero failed, cancelled, or skipped.
- `npm run demo`: passed; both mock tasks completed with three successful criterion checks and structured evidence.
- Ignore checks confirmed environment files, credentials, secrets, local state, compiled output, and dependencies remain excluded.
- Final Git inspection confirmed the same repository root, no remotes, and no commits. Source and documentation remain untracked; build output and dependencies are ignored.

No model API calls, provider integrations, new runtime dependencies, file moves, remote changes, or pushes were used. Remaining limitations include text-only checks, trusted in-process custom verifiers, no deadline/cancellation support, and no durable evidence storage. The README describes these limits and the required Phase 0 API migration.
