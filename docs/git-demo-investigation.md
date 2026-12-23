# Phase 4C.2 Git demonstration investigation

The original and fresh-fixture validation logs are preserved byte-for-byte in `artifacts/application-shell/demo-git-browser.txt` and `demo-git-browser-rerun.txt`, with additional copies and a SHA-256 manifest in `artifacts/phase-4c2-review/`. These ignored local artifacts contain fixture paths, not credentials. Do not overwrite them during later validation.

Original SHA-256: `4af07cfcf7d6185f34ef23c118d20c54b1619b4a754c81333a838837f2f1f0c6`.

Fresh-fixture rerun SHA-256: `02adf03b3c6b83996399e3389b6d051933a566315f1f6a9c78689011d003bc17`.

The original stack locates the rejection at the commit preparation following successful staging, in `GitService.prepareInternal`. That guard rejects disabled mutations, ambiguous prior actions, detached HEAD, or a fingerprint that differs from the supplied inspected state. The fixture enables local actions and creates a named branch, but did not record either state snapshot at failure.

A diagnostic gap exists in the caller: `inspect()` catches any capture failure and returns `available: false` with an empty fingerprint, while the demonstration unconditionally uses that fingerprint for preparation. If inspection is unavailable and a subsequent capture succeeds, preparation rejects with the same generic stale-state error. A genuinely changed repository fingerprint also reaches this guard. The original log has no command statuses, timings, inspected availability, or fingerprints; therefore it cannot distinguish these causes retrospectively. A timeout under load is a hypothesis, not a proven historical fact. The subsequent isolated fresh-fixture run completed staging, commit and local-bare push.

The confirmed failure mechanism is conservative refusal at the state/approval boundary, combined with insufficient diagnostics and a missing availability check in the demo. No evidence shows an unapproved commit or push occurred. Follow-up work should reject unavailable inspections explicitly, label budget/command failures without logging raw Git stderr or environment, and test this failure path deterministically. Do not relax fingerprints, execution deadlines, or approval checks to make the demo pass. Preserve both original observations.

## Follow-up diagnostic hardening

The application now labels unavailable inspections as `inspection_deadline`, `command_failed`, or `review_required` without returning raw command output. Preparation rejects an empty/invalid fingerprint before any Git capture or action. Both Git demonstrations check `available` before preparing every stage/commit/push. An isolated deterministic fault-injection test reproduces the unavailable-inspection/empty-fingerprint path and confirms that no action is recorded or dispatched. This confirms that failure mechanism, not the unrecorded historical trigger; the original specific capture failure remains unknowable from its old generic log. Neither original log was modified.

## Interface redesign investigation

Before checkpoint df851b1, an isolated read-only capture of the approved THALA tree reproduced `review_required` with the internal cause `Repository review size limit` (524288-byte assembled review ceiling). This current observation does not retroactively establish the old demo trigger. The ceiling and all other safeguards remain unchanged. The interface now explains safe possible causes and host remediation; it neither logs raw capture errors nor offers a bypass.
