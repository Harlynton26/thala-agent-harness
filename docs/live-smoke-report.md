# Owner-authorized one-shot Codex smoke test

## Checkpoint and offline validation

The reviewed Phase 2A implementation is checkpointed locally at `364f53f`. Before that commit, strict type checking, all 98 tests, the original mock demonstration, the offline CLI demonstration, and staged diff/credential-pattern checks passed. The approved MIT notice remains `Copyright (c) 2026 Lynda Speece`. No code was changed to obtain the live result.

## Live outcome

**The live integration executed successfully and independently verified the exact expected response.** The existing authenticated Codex CLI was used once; no agents were installed or authenticated again.

| Measurement | Observed result |
| --- | --- |
| CLI version | `codex-cli 0.179.0` |
| CLI task invocations | 1 |
| Harness retries | 0 |
| Observed CLI retry markers | None |
| Process outcome | `succeeded`, exit code 0 |
| Process duration | 8,927.49 ms |
| End-to-end duration | 9,264.40 ms, including setup and metadata probes |
| Task / run deadlines | 60,000 ms / 75,000 ms |
| Expected candidate | `THALA_SMOKE_OK` |
| Actual candidate | `THALA_SMOKE_OK` |
| Independent verifier | `text.equals`, passed, without trimming or normalization |
| Failures | None |

The existing `CodexCliAdapter` performed two local metadata probes (`--version` and `exec --help`) and exactly one `exec` task invocation through the existing subprocess transport. No second task invocation or fallback was attempted. The task requested only the exact token and instructed Codex not to inspect files, run commands, or use tools. The orchestrator required independent verification before task success. The exact candidate was independently checked again in-process without an additional CLI or model call.

The fixed sandbox policy was `read-only`. Provider approval configuration remained unchanged; no trust grants, approval bypasses, rule-skipping options, or automatically weakened controls were used. Authentication and provider permissions did not block this run. This validates one trivial request, not every permission path or future model/provider configuration. One CLI task invocation is the measured unit; this report does not equate it to a guaranteed count of provider-internal HTTP requests.

## Workspace, privacy, and cleanup

The native CLI ran in a fresh OS temporary directory outside the THALA repository. Its workspace contained only newly generated Git metadata, initialized using an empty Git template. No personal information, credential files, or project source were copied into it. The configured working directory was explicitly approved for this test. Existing authentication/profile environment names were explicitly allowed for this one authorized invocation; their values were neither printed nor persisted in the report.

Workspace contents were hashed before and after the invocation and were unchanged. The temporary workspace and its empty template were removed after process completion. The ignored local one-shot reservation prevents an accidental rerun under this authorization. Ordinary tests and demos remain fully offline, and the provider adapter remains disabled by default for future callers.

The [sanitized machine-readable record](live-smoke-result.json) contains status, monotonic durations, byte counts, independent verification evidence, failures, and content-free lifecycle events. Raw CLI stdout/stderr, executable locations, user-profile paths, temporary-directory paths, and credential values are intentionally absent. This report grants no permission for another live test.

## Preserved limitations

The process exited normally; termination behavior was not exercised by this smoke test. Windows handling terminates only the direct child and does not guarantee descendant termination or process-tree isolation. POSIX process-group termination is best effort, can miss escaping descendants, and was not exercised on this Windows host. Read-only CLI operation is not a complete OS sandbox, cannot reverse side effects, and still depends on the provider's implementation and existing configuration. These limits remain as documented in [CLI integration](cli-integration.md).

The checkpoint and smoke evidence are local only. No GitHub push was performed.
