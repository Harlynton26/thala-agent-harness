# Controlled workspace changes

Phase 4B Workspace/Preview was validated with 362 tests, strict checks and builds, then checkpointed locally as `c0b5449`. This phase adds a separate human-approved change service. The source viewer and direct CLI agents remain read-only. No core runtime dependency or provider permission was added.

## Use

Run `npm run center`, connect an approved workspace, and open **Changes**. **Run offline proposal agent** executes a deterministic mock agent through the existing engine and independent exact-output verifier. It proposes `thala-proposal-demo.txt` without writing it. If that file exists, a later request proposes appending a fixed line. Every request still needs its own review and approval. No live provider is contacted.

Choose a proposal, inspect the path, base version, digest and readable additions/removals. Expand **Full original and proposed content** for exact complete text, including unchanged portions. The diff is a conservative changed-region display, not a minimum-edit algorithm. Lines carry addition/removal symbols as well as colors. HTML and instructions in output are escaped text, never commands.

Check the explicit review checkbox, then **Approve and apply reviewed changes**. This action sends only the proposal ID, exact digest and ordered target paths. Reloading or changing the proposal invalidates the checkbox. A successful response contains per-file observed/expected SHA-256 evidence. This proves the observed UTF-8 bytes matched the proposal, not that the program works or its semantics are correct. Run project-specific tests separately; THALA does not execute proposed files or project commands.

The browser cannot approve new roots, provide shell commands, choose an executable or relax exclusions. There is no file deletion, rename, mkdir, chmod, command runner, automatic commit, push or unrestricted write endpoint.

## Agent integration

Host application code can submit an untrusted structured result through:

```ts
await changes.propose(
  { kind: 'agent', id: 'configured-offline-agent' },
  { files: [{ path: 'src/example.ts', content: 'export const value = 2;\n' }] },
);
```

The host establishes the agent identity; a provider's self-reported identity is not authentication. `ChangeService` is application code under `command-center/server/changes.ts`, not a filesystem capability handed to model adapters. Developers must explicitly validate/route structured agent results to it. Arbitrary JSON in existing Agent Room messages does not automatically become a proposal or approval. The initial UI exposes only the fixed offline proposer. It does not enable new live tools, providers or CLI permissions.

One proposal contains one to four complete file contents: at most 32 KiB of proposed UTF-8 per file and 64 KiB of serialized input in total. Existing files must meet the viewer's 64 KiB read bound. Parent directories must already exist. Empty text is a permitted replacement, not permission to delete a file. Unsupported files, links, junctions, hard-linked aliases, binary text, NUL, malformed Unicode, sensitive names, generated paths and credential-redacted source are rejected. UTF-8 BOM files are rejected for editing rather than silently normalizing their bytes. No newline or whitespace normalization is applied.

## Approval and application

1. Capture the approved workspace identity, original content/hash, file identity/mtime/mode fingerprint, proposed content/hash and author. Persist the entire proposal before returning it. Sensitive records are rejected rather than approving redacted content.
2. Re-read the durable proposal when approving. Check its digest, ordered paths, current workspace identity and every original file version/identity. New files must remain absent. Reject stale content or same-byte file replacement. Rejected approval attempts for identifiable proposals receive a bounded `change.rejected` audit record without persisting attacker-supplied request values.
3. Durably reserve the proposal before any write, then record explicit human approval and the exact-byte acceptance criterion. Reserve each target's workspace/path/original-content version to block competing or restarted applications. Required storage must complete synchronously; failures cannot fall back to unrecorded writes.
4. Write a service-generated hidden temporary file in the already-approved parent, flush it, and recheck the target. Existing files are replaced by rename; new files use exclusive creation (`wx`) and a flushed file handle so a newly appeared file cannot be overwritten. All handles close and ordinary temporary files are removed on completion/error.
5. Re-read each resulting file independently of the proposing agent. Record observed versus expected hashes, then check all targets again before recording application success. Recovery requires matching approval, start, reservation and per-file verification records; a completion claim without evidence is insufficient.

The HTTP approval endpoint is protected by the existing session token, exact same-origin/Host/fetch-metadata checks, strict fields and bounded JSON. Approval is a local human UI action, not a cryptographic attestation of a person's identity. Trusted same-origin application code and processes with access to the local host/session remain trusted. No approval capability is provided to agents or preview frames.

## Interruption and reconciliation

Multi-file application is **not transactional**. A process interruption or second-file failure may leave earlier files changed. An interrupted exclusive creation may leave a partial new file. Reservations are permanent: missing completion, invalid evidence, corrupted records or uncertain storage require reconciliation, never automatic replay. A crash can leave a hidden `.thala-change-*` temporary file; it is excluded from browsing and must be inspected/removed by the host, not blindly treated as a resumable change.

The UI reports `reconciliation_required` for active or interrupted reservations without sufficient settled evidence. It does not automatically roll back: rollback could overwrite a later human edit. Unresolved proposals block new proposals for their affected paths, including older proposals outside the latest-20 UI list. Disjoint targets remain usable. A legitimate later proposal based on a new successfully established file content version can proceed; cycling back to a previously reserved original content is conservatively blocked. Do not remove reservation files to make a retry pass.

This phase deliberately has **no automatic reconciliation or release UI**. The host must inspect current files, original/proposed bytes and durable `change.*` records, establish what happened and reconcile offline under its own controlled procedure. The generic durable-history reconciliation helper records a decision/evidence without releasing reservations. Recovery never silently repairs, resumes, or declares an ambiguous change applied.

History stores original/proposed source and verification evidence locally, unlike the read-only viewer. `.state` remains ignored. Keep credentials out of source; pattern/value redaction is incomplete, and unknown secrets may be stored if the host approves inappropriate source. Recovered proposals are checked against current redactions again and refused if they now contain recognized secrets. Checksums detect ordinary corruption, not malicious rewriting by a privileged local user. The store, host policy, proposing integration, writer and independent observer remain trust boundaries. Hostile in-process code can lie about filesystem observations; evidence validation cannot prove a verifier honest.

## Read-only Git

Optionally configure the host process with `THALA_GIT_EXECUTABLE` set to an absolute native Git executable before launching THALA. For example in PowerShell:

```powershell
$env:THALA_GIT_EXECUTABLE = (Get-Command git).Source
npm run center
```

This value is host-controlled and never accepted through the browser or agent configuration. No Git installation/discovery API is exposed. Without it the UI explicitly reports Git unavailable. A local `.git` directory is required; linked worktrees/submodules with `.git` pointer files, common-directory/alternate-object pointers, linked critical metadata paths and parent-directory discovery are unsupported. Every command explicitly binds both Git directory and worktree to the approved root, overriding `core.worktree` redirects.

**Read Git status** displays bounded porcelain changes after sensitive/unsupported paths are filtered. At most 256 records are examined / 200 visible paths shown; untracked directory summaries and renames may be omitted. **Read Git diff** accepts one allowed relative source path and shows the current unstaged Git diff only; untracked files have no index diff. This is deliberately not a full repository management view or staged-diff browser.

Fixed argument arrays use the existing subprocess adapter, `shell: false`, a host-approved cwd, narrow environment inheritance, no credential environment, 5-second deadlines per command, 64 KiB stdout and 4 KiB stderr bounds, with only one active Git inspection per service. Errors never expose raw stderr. Optional index writes, fsmonitor, hooks, pager, external diff, text conversion, object replacement, lazy remote fetching and submodule inspection are disabled. Before status/diff, bounded config inspection refuses configuration includes without following them, and refuses **any configured content filters**, so clean/process filters cannot become arbitrary project command execution. Repositories using Git LFS filters therefore report unavailable. A Git version supporting `--no-lazy-fetch` is required; unsupported versions fail closed. No hooks, filters, project tasks, commits or network commands are requested.

These choices follow official [Git diff controls](https://git-scm.com/docs/git-diff), [status background-refresh guidance](https://git-scm.com/docs/git-status), [worktree and no-lazy-fetch options](https://git-scm.com/docs/git), and [filter behavior in gitattributes](https://git-scm.com/docs/gitattributes). Git itself and the remaining repository object database remain trusted local inputs. Concurrent hostile metadata/config replacement is outside portable path-check guarantees.

## Limitations and validation

Portable Node checks are not complete protection from operating-system filesystem races. A privileged local process can swap paths or Git configuration between checks. Existing-file replacement is atomic at the file rename boundary where the OS supports it, not across files. File flushes are used, but parent-directory durability and Windows metadata/ACL preservation are not guaranteed. Original normal mode bits are retained; this is not a full metadata backup. Existing Windows direct-child/POSIX process-group termination limitations remain unchanged.

Run `npm run typecheck`, `npm test`, `npm run center:build`, `npm run center:test`, and `npm run demo:changes`. For the optional native Git fixtures, set `THALA_TEST_GIT` to the host's absolute Git executable before `center:test`; without it those two integration fixtures explicitly skip. Isolated Windows junction/hardlink fixtures need a host filesystem context capable of creating them; do not change OS privileges to force a pass. Interface tests use one worker to limit Windows resource contention, retaining the existing five-second test limits and assertions.

Tests cover malicious paths, links/junction substitution, sensitive data, malformed input, tampered approval/durable records, same-byte replacement, stale/newly appeared targets, duplicate/concurrent requests, legitimate later changes, partial writes, real child-process interruption, storage failures, final evidence mismatches, Git helper refusal, and UI approval/reconnection behavior. `server-dist/fixtures/changes-browser.js` is a manually launched isolated browser fixture; it never edits the real project. `demo:changes` simulates human approval only inside a temporary offline test workspace, clearly labeled in its output.

## Recorded validation

Windows, Node v26.12.1, Git 2.56.0.windows.4:

- 400 tests passed: 260 engine, 99 server (including 32 new controlled-change tests), and 41 interface (including six new change-interface tests). Native Git and actual junction/hardlink fixtures ran with no skips in a host filesystem context; no ACL changes or agents were installed.
- Strict engine/client/server checks and production builds passed. All six existing offline demonstrations and the new isolated editing demonstration passed.
- The first concurrent validation runs exposed five-second interface test timeouts under host contention. No assertions or limits were relaxed. A full run with one UI worker passed; the checked-in runner now uses that lower-resource setting.
- Browser smoke testing confirmed disabled approval before review, readable modified/new-file diffs, explicit application, matching independent evidence for both files, recovery after browser reload, actual updated source in the separate viewer, continued verified Agent Room execution, explicit Git-unconfigured reporting, and a newly generated offline proposal still requiring approval. Browser-only transient selector failures were re-observed rather than repeating the write. All application writes stayed in a temporary fixture project. The real approved repository also displayed read-only Git status and its selected README diff; an initial bounded availability failure required an explicit later check. No real-project proposal was applied and no preview server was contacted. Additional Git fixtures check worktree redirection, includes, pointer metadata and zero remote requests for a missing promisor object.
- Original benchmark fixtures/references remain untouched. The original 96-trial profile still reports 9 correct acceptances, 63 correct rejections, 21 false acceptances, 3 false rejections and 24 operational failures. The comparison intentionally exits nonzero. The separate 27-trial durable profile retains 6 correct acceptances and 21 correct rejections with no false acceptances/rejections or operational failures. No new benchmark superiority claim is made.

Screenshots: `artifacts/controlled-changes/proposal-review.jpg` and `application-evidence.jpg` show an isolated fixture, not edits to the THALA repository. This implementation was subsequently checkpointed locally as `2e1f6b3` (Phase 4C.1). No provider calls, GitHub push or publication occurred. Node 22 and POSIX execution remain untested in this Windows session. Later [controlled Git integration](controlled-git.md) adds a separate host-policy and human-approval boundary for staging, local commits and pushes.
