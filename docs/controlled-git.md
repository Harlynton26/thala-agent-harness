# Controlled Git integration

Phase 4C.1 was reviewed, validated with 400 tests and locally checkpointed as `2e1f6b3`. Git integration remains in the local application, independently of the orchestration engine. It adds no runtime package, agent filesystem capability, provider call, automatic commit or automatic push.

## Host setup

Select an installed absolute native Git executable through `THALA_GIT_EXECUTABLE`, then launch `npm run center`. The application never installs Git, accepts executables from the browser, or alters global configuration.

The ignored host-only `.state/git-policy.json` enables local actions for specific existing workspace approval IDs and establishes a commit identity. Missing policy means **read-only inspection only**; malformed policy fails startup. For example:

```json
{
  "localWorkspaces": ["my-project"],
  "author": { "name": "Your commit identity", "email": "your-email@example.com" },
  "credentialHelper": null,
  "destinations": []
}
```

This example enables reviewed staging and local commits, not pushes. It does not grant a new workspace root. Connect the corresponding approved Workspace first, then use the Git navigation link and **Refresh repository**. Non-Git projects continue to support Workspace, Preview and Changes; no repository is initialized automatically.

Optional GitHub push configuration uses exact HTTPS repositories, remote names and branches:

```json
{
  "localWorkspaces": ["my-project"],
  "author": { "name": "Your commit identity", "email": "your-email@example.com" },
  "credentialHelper": "C:/Users/you/AppData/Local/Programs/Git/mingw64/bin/git-credential-manager.exe",
  "destinations": [
    { "workspaceId": "my-project", "remote": "origin", "repository": "OWNER/REPOSITORY", "branch": "main" }
  ]
}
```

Choose the actual existing trusted native credential helper installed on your host. The example path is illustrative, not discovered or installed by THALA. Only an absolute path without spaces/shell characters is currently supported, and linked helper files are rejected. Some common Windows Program Files installations therefore require a different host-supported authentication configuration outside this phase; THALA does not copy helpers or change permissions to work around it. Restart THALA and reload after host policy changes. No browser policy editor or credential input exists.

The remote must already be configured in Git. THALA displays safe fetch/push URLs and refuses to push if they differ, contain credentials, have multiple values, use SSH/other schemes, or do not match the exact host-approved GitHub repository and current branch. It never changes remotes. An approval for one repository/branch is not permission for another.

## Human workflow

1. **Inspect:** view current branch, commit, configured remotes, supported changed files and their staged/unstaged diffs. Sensitive or unsupported entries are omitted with counts. A separate cached-index path check detects even staged gitlinks hidden by porcelain's submodule suppression. Unsupported staged entries block commits rather than authorizing a partial review.
2. **Stage:** select specific files, choose **Review selected staging**, then review complete proposed UTF-8 contents, paths and modes. The checkbox and **Approve staging selected files** authorize those exact bytes. The source files remain untouched. Staging bypasses content conversion by writing exact bytes, rather than letting repository filters or line-ending conversion silently change them.
3. **Commit locally:** inspect **Exact staged diff**, enter a message, choose **Review local commit**, review the frozen diff/message/branch/identity and approve the local commit. No commit is made while preparing a review. No push is prepared or dispatched by commit approval.
4. **Push separately:** choose an exact host-approved destination and **Review push separately**. Review destination, branch, full commit ID and approval digest, then explicitly check and press **Approve and push exact commit**. A push uploads that commit and reachable history, not just the displayed latest diff. Remote hooks, CI and branch protections remain under the remote operator's control.

Every prepared action expires after five minutes and is single-use. Approval sends only its immutable ID and digest; executable arguments, file lists, commit text and remote URLs cannot be changed in the approval request. Edits to local review inputs invalidate the UI checkbox. Reconnection clears pending UI approval; durable history remains available.

## Execution and evidence

`GitService` captures a repository fingerprint covering approved root identity, branch/HEAD, bounded raw index/configuration hashes, all index entries, status, supported file identities/content and safe remote configuration. It re-captures state before mutation and rejects stale files, changed HEAD/index/remotes, detached HEAD or unresolved previous actions. Index-only stat-cache refresh is disabled explicitly, including legacy read-only Git inspection; inspection does not intentionally write the index. External Git clients can still cause conservative stale-state rejections.

Required durable records precede mutation: `git.prepared`, a permanent action reservation, `git.approved` and `git.started`. Storage errors cannot authorize unrecorded dispatch. A conventional exclusive `.git/index.lock` serializes cooperating Git writers; existing locks are never deleted or stolen.

- **Staging:** copy the original index into a service-generated alternate index; write exact source blobs with `hash-object --no-filters`; update only selected entries. Recheck the repository, flush the completed index lock and publish it by rename. Verify each selected index object independently. Existing staged entries are preserved; source files are not changed.
- **Commit:** use an alternate index to write the reviewed tree, create a commit with a host-established author/committer and exact message, then independently read the commit object to check tree, parent and message. Recheck state and use `update-ref` with the expected old commit, then observe the updated branch. No merge, reset, checkout, amend or signing command is exposed.
- **Push:** after separate approval, recheck state and push one explicit `COMMIT:refs/heads/BRANCH` refspec to the frozen destination. No force, deletion, mirror, tags or submodule recursion option is used. HTTP redirects are disabled so a moved repository cannot silently change the approved destination. Observe that exact remote branch with `ls-remote` before recording success. A successful command without matching remote evidence is not sufficient.

`git.completed` records verification evidence. Identifiable rejected approvals receive `git.rejected`; uncertain or failed started actions receive `git.failed`. The Git action history shows the latest twenty records, while recovery checks all relevant actions. Original benchmark references are unchanged.

## Authentication and configuration execution boundary

Git authentication is separate from Codex CLI and model API authentication. THALA never reads a token from an API request, saves credentials, exposes helper output or manages logins/accounts. For a separately approved real push, Git may use only the explicitly selected existing helper and its existing authenticated host store. Interactive credential prompts are disabled. Missing authentication stops the action; there is no automatic login or retry. Git's normal trusted helper behavior remains outside THALA's process and must be reviewed by the host administrator.

Git commands use fixed structured arguments and `shell: false`, exact approved worktree/Git-directory options and a narrow environment. System/global Git configuration and arbitrary credential environment inheritance are disabled. Repository configuration includes, content filters, URL rewrites, HTTP/credential overrides, custom remote programs, sparse/in-progress operations and indirect metadata are rejected. Source links, Windows junctions, credentials, binary/oversized content and unsupported index entries retain existing exclusions. Native Git itself and its object database remain trusted local inputs.

Project hook execution is disabled through a checked empty host-owned hooks directory. Commit creation uses `commit-tree`; signing and askpass programs are disabled. External diff/text-conversion helpers, fsmonitor, automatic stat-cache refresh and lazy fetching are disabled. These controls deliberately do **not** run project tests, hooks or signing policies. If your project requires them, run its approved workflow externally; THALA does not bypass remote enforcement or claim those checks passed. Remote-side hooks/automation cannot be disabled or isolated by this client.

Read/prepare operations have 15-second cooperative budgets; approved actions have 60 seconds overall, with 5 seconds per local command and 30 per push/remote verification command. At most two request budgets and one mutation are active per service. Timers are cleaned up. Source reads are limited to 64 KiB, native streams to 64 KiB stdout / 4 KiB stderr, repository review to 512 KiB, prepared review to 256 KiB, and index/config reads to 1 MiB / 128 KiB. Large or unsupported reviews fail closed rather than silently truncating an approval. The UI waits slightly longer than server budgets and does not retry requests.

The approach follows official [Git index plumbing](https://git-scm.com/docs/git-update-index), [commit-tree](https://git-scm.com/docs/git-commit-tree), [push/refspec rules](https://git-scm.com/docs/git-push), [credential-helper behavior](https://git-scm.com/docs/gitcredentials) and [automatic index-refresh configuration](https://git-scm.com/docs/git-config).

## Recovery and limitations

An interrupted stage may leave objects, an alternate index or an index lock; a commit failure may leave an unreachable commit or an already updated branch; a failed push/verification may have changed the remote. These are explicitly uncertain, not silently successful. Permanent reservations and incomplete records block further Git mutations for that workspace pending host reconciliation. No automatic retry, lock expiry, rollback or force operation is provided. A browser/request disconnect does not revoke an action already approved or undo its effects; consult durable outcomes before attempting another action. Read-only browsing remains available. Never delete a lock or reservation merely to make a retry pass. The current UI has no reconciliation-release wizard; inspect repository state and durable records under a host-controlled recovery procedure. The generic history reconciliation helper records evidence without releasing reservations.

This is not a transaction across local files, refs, remote services and history, and it does not guarantee exactly-once external execution. Portable checks and cooperating Git locks cannot defeat a privileged process changing paths/configuration at adversarial instants. Windows directory flush/ACL limits and direct-child termination, and POSIX best-effort process-group termination, remain unchanged. Deadlines cannot forcibly interrupt arbitrary synchronous code or reverse external effects. A hung native filesystem operation or malicious trusted verifier/observer is outside complete isolation guarantees.

The deliberately limited first version supports ordinary local worktrees, bounded UTF-8 text files, local unsigned commits and configured GitHub HTTPS pushes. It does not stage deletions/renames, unstage/reset, edit remotes, initialize repositories, merge, rebase, resolve conflicts, sign commits, support linked worktrees/submodules/partial-clone configurations, or handle arbitrary Git authentication schemes. Existing staged unsupported files require external review. Conservative decoding/secret checks can reject harmless content. Secret filtering is best effort and does not certify the full repository history safe to publish.

## Reproduction

```powershell
$env:THALA_TEST_GIT = (Get-Command git).Source
npm run typecheck
npm test
npm run center:build
npm run center:test
npm run demo:git
```

Native Git integration tests explicitly skip when no host test executable is configured. Validation must configure it to test real behavior. Fixtures disable host Git configuration, use isolated projects (including paths with spaces), and push only to disposable bare repositories. Their simulated human approvals are test-only. No GitHub endpoint or real authentication store is used by fixture tests/demos. Windows junction tests require a host filesystem context able to create junctions without privilege changes.

For manual browser tests, launch `node command-center/server-dist/fixtures/git-browser.js` after building, with the same test Git environment. Its separate temporary ledger and bare remote are not the THALA repository. The programmatic bare-transport injection is available only to trusted fixture setup; production host policy and HTTP requests cannot enable it.

## Validation results

Validated on Windows with Node v26.12.1 and Git 2.56.0.windows.4. The unique validated set is **428 tests**: 260 engine, 99 existing server regressions, 23 controlled Git cases and 46 interface tests. Counts combine the full regression run and subsequent focused hardening runs; all native Git fixtures were explicitly configured and no relevant tests were skipped. Strict engine/client/server checks and production builds passed. All eight offline demonstrations passed, including the public `demo:git` command.

Git cases cover existing/non-Git and unborn repositories; file selection and preservation of other staged entries; paths with spaces; traversal, junctions and sensitive paths; exact staged review; expiry, tampering, stale files/index/HEAD/remotes; concurrent/duplicate requests; required-storage failures and interrupted reservations; real process interruption after index publication; non-fast-forward rejection; credential URL redaction; hook/signing refusal; configured filters/includes/rewrites; and hidden staged gitlinks. The original benchmark fixtures and reference outcomes were not changed.

Browser smoke tests confirmed separate disabled-until-reviewed staging/commit/push controls, exact staged content, destination/branch/commit binding, verified bare-remote results, and three recovered completed actions after reload with no replay. The real THALA repository displayed its branch, commit, configured origin and changed files after restart; host policy correctly kept its mutations/pushes disabled. No real-project Git action was dispatched through the new service. No GitHub push, model call, credential-store test or publication occurred.

Development validation exposed and corrected three issues: the guard initially inspected command-line safety overrides instead of repository-local configuration; automatic Git index stat refresh invalidated read-only snapshots; and porcelain submodule suppression could hide staged gitlinks. Criteria were strengthened rather than changing expected outcomes. A real-repository cold-start check also reached its read deadline; consolidating index reads and avoiding unnecessary blob/diff reads restored inspection within the unchanged budget. A premature local-server restart during Vite asset replacement was corrected after the build completed; the application was restored and verified connected.

Screenshots in ignored `artifacts/controlled-git/` include `local-commit-review.jpg` and `separate-push-review.jpg`, captured in disposable fixtures. They are not live GitHub operations. No new runtime dependency, global Git configuration change, provider permission expansion, license change or lockfile change was introduced. Proposed changes were reviewed for credentials and unintended files. This Git implementation remains uncommitted for owner review; the preceding Phase 4C.1 checkpoint is local. Live GitHub authentication, Node 22 and POSIX behavior remain untested; manual reconciliation and the documented process/filesystem trust boundaries remain limitations.
