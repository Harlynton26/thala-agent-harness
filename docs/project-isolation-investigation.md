# Project-code isolation investigation

The proposal-only API path is separate from local project execution. No new software, paid service, OS feature, ACL grant or weaker policy was installed/enabled during this investigation. Only OS/command/WSL status metadata was inspected. No generated WaveLab code was run.

Local findings (see artifacts/openrouter/isolation-capabilities.json): Windows 11 Home 10.0.26300; Docker, Podman and WindowsSandbox commands not found; wsl.exe exists but reports that Windows Subsystem for Linux is not installed. The shim is not evidence of an available Linux/container runtime. Hardware virtualization support was unavailable from this inspection, not reported false/zero. Microsoft documents that Windows Sandbox is unsupported on Home; no unsupported edition workaround or upgrade was attempted.

There is currently no validated ready-to-use THALA project-execution isolation backend. Ordinary Node subprocesses, Node vm/worker/permission flags, a development browser, Codex read-only mode, and the assistant's own managed tool sandbox are not substitutes for a dedicated approved THALA boundary. None was enabled as a fallback. The behavioral verifier remains host-side machinery with simulated tests; an installed observer/runner and durable approval/reservation/evidence integration remain outstanding.

Built-in Windows AppContainer APIs are a possible future engineering path, combined with Windows Job Objects and a trusted observer outside the candidate. Microsoft documents capability-based file/network/process/credential restrictions; job limits can manage processes/resources. This does not mean a safe launcher already exists. THALA has no reviewed helper/profile, validated capability/ACL policy, resource restrictions, credential/handle inheritance controls, external DOM driver or descendant-cleanup proof. Implementing and testing such a helper would need a separate owner-reviewed scope; do not infer complete containment from a low-integrity token or Job Object alone.

A separately owner-approved WSL2/VM/container installation is another future option, but installation requires permission and WSL alone is not hostile-code isolation. Host-drive mounts, interop, networking, credentials, writable shared paths and kernel/process/resource boundaries must be controlled. No installation or purchase is requested by this change, and no OS configuration was changed.

Before executing generated code, require an ephemeral per-attempt candidate snapshot, no host credentials/unrelated readable or writable paths, default-deny network, host-owned executable/arguments and explicit separate execution approval, bounded resource/deadline/process lifetime and externally observed numerical/DOM/build behavior. The trusted harness must be outside the candidate's mutation boundary. Bind records to the exact candidate and policy, reserve the execution durably, reject stale/tampered approval, and require reconciliation after ambiguous interruption. Verify denied file reads/writes, symlink/junction escape, network and subprocess attempts, forged receipts, observer tampering, resource exhaustion, cancellation/descendants, cleanup failure and restart recovery using isolated fixtures before enabling the backend.

The current behavioral verifier's finite tests do not establish arbitrary semantic equivalence, observer honesty, OS integrity or exactly-once external execution. Windows/POSIX process-tree termination limitations, filesystem races and inability to undo external side effects remain documented. Existing benchmark results were not modified or pooled with new provider tests.

References:
- https://learn.microsoft.com/windows/security/application-security/application-isolation/windows-sandbox/windows-sandbox-overview
- https://learn.microsoft.com/en-us/windows/win32/secauthz/appcontainer-isolation
- https://learn.microsoft.com/windows/win32/procthread/job-objects
