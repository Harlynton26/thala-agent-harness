# Phase 2A: CLI agent integration

This document records the initial offline implementation and validation, preserved in local checkpoint `364f53f`. A later, separately owner-authorized one-shot live test succeeded; see the [live smoke report](live-smoke-report.md). Historical statements below about no live calls refer to the initial offline validation. No general authorization for further provider calls is implied.

## Baseline checkpoint and scope

Phase 1B was reviewed in the reconciled repository, including its full ten-file diff, deadline guards, partial verification evidence, resource cleanup, and adversarial tests. Strict type checking, all 70 tests, and the mock demonstration passed before local checkpoint `8e7e900` was created. Phase 1A remains at `0306c83`. Existing origin and Git history are preserved; nothing is pushed.

Phase 2A implements transport and protocols, not a GUI or provider service. No agent was installed, authenticated, or sent a live task. Fixtures simulate provider responses. Running either demo uses only project code and the installed Node.js runtime.

## Provider-independent interfaces

- `SubprocessExecutor` launches an explicitly configured program with an argument array and optional stdin. It returns a frozen `ProcessExecution` report.
- `CliProtocol` is trusted host code implementing `encode(ModelRequest)` and `decode(stdout)`, with `operation: 'read-only'`. It selects a provider's documented protocol; it cannot choose the executable or working directory per generated response.
- `CliModelAdapter` connects the protocol to the transport and implements the existing `ModelAdapter` interface. Execution/protocol failures throw `AgentExecutionError` with bounded diagnostics and a generic message.
- `AdapterAgent` bridges any model adapter into the existing registry/orchestrator. It returns a string or a structured `{ text, execution }` response. Existing mock and string-returning agents continue to work.

Only text reaches independent task verification. Provider output fields such as `passed`, tool-call instructions, exit-zero status, or completed-turn events are not acceptance evidence. A task with correct transport execution can still fail verification. Error-shaped provider messages never become arbitrary JavaScript, executable paths, arguments, or environment settings.

Gemini CLI and Claude Code can later implement their own vetted read-only `CliProtocol`/capability checks and reuse the same transport. Future model APIs can implement `ModelAdapter`; none are implemented here.

## Transport configuration

```ts
const executor = new SubprocessExecutor({
  executable: ownerSelectedAbsoluteExecutable,
  prefixArgs: ownerSelectedStaticArguments,
  workingDirectory: ownerApprovedDirectory,
  approvedWorkingDirectories: [ownerApprovedDirectory],
  timeoutMs: 60_000,
  maxStdoutBytes: 262_144,
  maxStderrBytes: 65_536,
  maxInputBytes: 65_536,
  terminationGraceMs: 200,
});
const result = await executor.execute({ args: structuredArguments, stdin: inputText, signal });
```

Directory approval is a host configuration decision, not an interactive THALA approval dialog. Directories must exist, are canonicalized, and must match an explicitly approved directory exactly. Descendants are not automatically approved working directories. The canonical path is rechecked before spawning. This reduces ordinary retargeting mistakes; it does not eliminate filesystem races or restrict a child's filesystem access.

The executable must be absolute. No PATH lookup, shell strings, command interpolation, implicit Windows `cmd /c`, or shell-wrapper fallback is used. `.cmd`, `.bat`, and `.ps1` executables are rejected on every platform. On Windows, choose a native `.exe`, or deliberately select an absolute runtime such as Node with a trusted script entrypoint in `prefixArgs`. Arguments use Node's standard Windows quoting; `windowsVerbatimArguments` is false and child windows are hidden. Task text goes on stdin in the Codex implementation and demo, not into command-line flags.

Argument lists are copied, limited to 256 strings and 64 KiB total, and reject NUL bytes. Input and each output stream have independent raw-byte limits; configurable limits range from 1 byte through 16 MiB. Oversized input fails before launch. Oversized output is retained only up to its cap, marked truncated, and triggers termination. Truncated output is never parsed as a successful candidate. Diagnostics decode UTF-8 with replacement for incomplete/invalid byte sequences and are not a binary transport.

Reports contain outcome, bounded stdout/stderr, observed stream byte counts, truncation flags, exit code/signal, monotonic duration, termination mode, and whether direct-child exit was observed. Statuses distinguish `succeeded`, `nonzero_exit`, `spawn_failed`, `cancelled`, `timed_out`, `output_limit`, `input_limit`, `io_error`, and `termination_failed`. Executable paths, arguments, cwd, and environment values are not included in the report. Invalid host configuration throws before launch. Nonzero exit and malformed protocol output are task execution failures, not verification failures.

## Environment and diagnostic privacy

The default environment inherits only PATH, SYSTEMROOT, WINDIR, TEMP, TMP, LANG, LC_ALL, and TZ. It does not implicitly inherit credentials, HOME/USERPROFILE, provider variables, NODE_OPTIONS, NODE_PATH, or dynamic-loader injection variables. The environment is snapshotted; Windows case-insensitive name collisions are deduplicated when applying explicit entries.

`inheritEnvironment` replaces that name allowlist; `environment` adds explicit key/value entries. Both are trusted owner configuration, never agent-generated data. Only opt in to authentication/profile variables after approval. The adapter does not read, copy, or install credential files. A child program may still discover OS profile directories or read credential files available to its account: environment filtering is not credential isolation.

Default lifecycle logs include neither raw streams nor executable/argument/environment data. Errors use generic messages and sanitized OS error codes. Raw bounded streams remain in returned diagnostic results and may contain secrets echoed by the child. Do not serialize entire results to external logs without separate access control and redaction. No generic secret detector can reliably redact arbitrary secrets emitted by an external program.

## Cancellation, deadlines, and process trees

The transport inherits the Phase 1B signal and exact monotonic deadline. It also has a default 60-second process budget, configurable per executor or invocation. A shorter run/task deadline wins. Standalone process timeout reports become `timed_out` task outcomes with subprocess scope; engine-owned cancellation/deadline state takes priority.

On interruption or output overflow, termination is requested immediately. POSIX uses a new process group and sends SIGTERM, escalating to SIGKILL after the configured grace; group kill is also attempted when a terminating parent closes. Windows uses Node's direct-child termination, without a shell or `taskkill` fallback. A second bounded wait reports `termination_failed` if direct-child exit cannot be confirmed. A child that exits while descendants hold pipes open receives a 100ms pipe-drain window; unresolved pipes produce `io_error` rather than hanging or reporting success. Harness timers and abort listeners are cleared on completion; streams are closed and late bytes cannot alter reports.

`termination: 'confirmed'` means only that direct-child exit was observed. Windows has no Job Object/process-tree containment here; grandchildren may survive. POSIX descendants can escape process groups or outlive failed signals. Permission errors, blocked event loops, OS scheduling, and external side effects prevent hard real-time or complete termination guarantees. The POSIX process-group path is implemented but was not executed on this Windows host.

An orchestrator cancellation can return before bounded subprocess cleanup finishes. In that case the task result may not contain final process diagnostics; standalone transport callers can await its terminal report. The transport remains responsible for termination and cleanup after the orchestrator stops waiting. Late responses cannot complete tasks, append logs, or initiate handoffs. A child or descendant that cannot be terminated may continue side effects or keep resources/process handles alive. Cancellation cannot reverse side effects or forcibly preempt arbitrary synchronous code in the engine.

## Optional Codex adapter and command verification

Official references checked for this implementation:

- [Non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode): exec, stdin, JSONL event envelopes, and ephemeral execution.
- [CLI reference](https://learn.chatgpt.com/docs/developer-commands?surface=cli): command/flag contract and sandbox selection.
- [Security documentation](https://learn.chatgpt.com/docs/security): provider-managed security controls.

Metadata-only local checks found npm CLI `codex-cli 0.179.0` and the app's native `codex-cli 0.179.0-alpha.5.1`. Both help surfaces expose the required flags. The commands run were `--version`, `--help`, and `exec --help`; no prompt was supplied. Local help/version emitted denied-access warnings for Codex's own temporary alias directories, but metadata commands succeeded. No attempt was made to repair external configuration or bypass those restrictions.

`CodexCliAdapter` defaults to disabled task submission. The host must first obtain explicit owner approval, then deliberately set `allowProviderCalls: true`. This is a host attestation, not identity verification or permission to call a provider granted by constructing THALA's demo. `inspect()` runs only version/help probes. Approved task generation probes capabilities before sending a prompt; an unsupported CLI fails closed. Feature probing is not certification of a binary's behavior or a guarantee of compatibility with every future release.

The fixed task argument vector is `exec --sandbox read-only --json --ephemeral --color never --cd <approved-directory> -`, optionally adding an explicitly configured model. The model request's abstract model identifier is not automatically translated into a provider model; omit the adapter's `model` setting to preserve the CLI's configured default. Prompts and handoffs are serialized on stdin. Additional raw flags, option-bearing executable prefixes, trust grants, approval bypasses, automatic approval flags, config overrides, and rule-skipping flags are not supported by the Codex adapter. It leaves the provider's approval policy unchanged. Approval requests in non-interactive execution may be rejected or cause failure; THALA does not auto-approve or retry with weaker controls.

The JSONL parser requires a started/completed turn and a completed agent message, rejects errors, failed turns, malformed items, incomplete streams, and events after terminal completion, and tolerates unknown nonterminal event names without executing their content. It accepts a candidate message, never a task-completion assertion.

Read-only sandbox enforcement belongs to the selected provider binary. Existing user/project configuration, trusted hooks, MCP servers, plugins, and provider permissions may affect behavior outside model-generated commands. THALA does not reset or weaken those controls and cannot guarantee that all configured extensions are read-only. Review them and the executable before approving a live run. `--ephemeral` does not promise that the CLI never writes temporary/authentication/configuration state. No live permission-enforcement or model/authentication interoperability test was performed.

## Running the offline demonstration

```sh
npm run typecheck
npm test
npm run demo
npm run demo:cli
```

The CLI demo uses `process.execPath` and the included offline worker. It explicitly approves its current directory, supplies structured stdin, collects process reports, independently verifies both candidates, and demonstrates a handoff. Tests use temporary directories under ignored `.state/` and remove them after subprocess cleanup. They never invoke installed external agents.

No runtime dependency, direct model API adapter, automatic retry, RAG, persistent memory, durable execution store, distributed worker, or graphical interface is added. Recommended follow-up is cross-platform CI and OS-backed containment, then independently vetted protocols for additional CLIs after owner authorization.

## Validation results

Validation ran on Windows with Node.js v26.12.1 and npm 11.20.0:

| Check | Result |
| --- | --- |
| `npm run typecheck` | Passed with strict settings |
| `npm test` | 98 passed; zero failures, cancellations, or skips |
| `npm run demo` | Passed; original mock handoff and verification |
| `npm run demo:cli` | Passed; two offline subprocess tasks with verified handoff and process reports |
| Native Windows checks | Argument quoting, spaces, Unicode, shell metacharacters, wrapper rejection, exits, cancellation, deadlines, and output caps passed |
| Complete Phase 2A diff | Sixteen intended files; whitespace check passed; no known credential or machine-home-path patterns found |
| Dependencies/history | No runtime dependencies added; lockfile, approved license, ignore rules, origin, and checkpoint history preserved |

Tests include malformed/missing provider output, failed turns, nonzero exits, missing executables, oversized streams/input, environment isolation, secret-free lifecycle logs, subprocess-only deadlines, engine cancellation/deadlines, and late response rejection. All provider events are simulated; real Codex was used only for local metadata checks. No provider authentication, model call, or live permission-enforcement test was performed. Phase 2A is an uncommitted working-tree proposal, exposed through intent-to-add entries for full review; no contents are staged and no push is performed.
