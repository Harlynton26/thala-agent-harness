# Manual numerical remediation validation (PowerShell 7)

These are owner-run instructions. Comprehensive validation has **not** been run for this
change. Ten isolated cases passed; do not infer full type safety or benchmark correctness.
Commands were checked against the root/command-center package scripts and benchmark source.
Use `npm.cmd` explicitly on Windows to avoid PowerShell npm.ps1 execution-policy differences.
Run blocks serially and inspect `$LASTEXITCODE` immediately after each native command.

## Repository and dependencies

```powershell
Set-Location -LiteralPath 'C:\Users\harly\Documents\Codex\2026-12-20\we-are-building-an-independent-open\outputs\thala-agent-harness'
git status --short
git branch --show-current
node --version
npm.cmd --version
# Only when dependencies are absent or a clean locked installation is needed:
npm.cmd ci
npm.cmd --prefix command-center ci
```

Expected branch: `fix/numerical-verification-maintainability`. A clean delivered tree prints
nothing for status. Node must be >=22. Installation should exit 0 without changing lockfiles.
Existing dependency security notices, if any, are not resolved by this remediation; review
separately. No dependency installation is necessary merely to inspect the commits.

## Targeted numerical tests

```powershell
npm.cmd run test:numerical
# Existing scalar/integer/security regressions in the hardening file, without a production build:
node --import ./scripts/register-typescript.mjs --test test/hardening.test.ts
```

Expected: exit 0, no failed/cancelled tests. The numerical file defines 54 cases including
parameterized cases; only ten were executed during implementation. The loader transpiles
on demand and does not type-check. A Node 26 module.register deprecation warning is expected;
it does not count as a test failure. Future loader compatibility should be reviewed when
upgrading Node. These commands do not contact model providers.

To repeat exactly the ten implementation cases (optional):

```powershell
$selection = '^(schema decimal bounds and enumeration|schema nested numerical arrays and exact integer fields|JSON consumers retain integer policy and parser budgets|decimal round-trip policy and safe integer boundaries|collection ordered vector with exact evidence|collection matrix mismatch details are bounded and ordered|collection shape mismatch compares no partial evidence|collection host policy is detached and forged approvals fail independently|collection matrix exact tolerance boundaries|collection recomputes evidence for a matching custom callback)$'
node --import ./scripts/register-typescript.mjs --test "--test-name-pattern=$selection" test/numerical.test.ts
```

Expected: exactly 10 cases, 10 passing. This optional rerun is for the owner; the implementer
has already used the entire ten-case execution allowance.

## Full regression tests

```powershell
$env:THALA_TEST_GIT = (Get-Command git).Source
npm.cmd test
npm.cmd --prefix command-center test
```

Expected: root TypeScript build succeeds, core Node tests pass, and command-center server and
Vitest UI tests pass with exit 0. The root build must precede command-center tests, which
import compiled root output. Run from the repository root with the explicit prefix shown;
do not use a root-level `npm exec vitest` invocation that bypasses the UI configuration.

## Strict TypeScript checking and production builds

```powershell
npm.cmd run typecheck
# Compile root output before the server's dist imports are checked:
npm.cmd run build
npm.cmd --prefix command-center run typecheck
npm.cmd run center:build
```

Expected: exit 0 for each command, no TypeScript diagnostics. The root `tsconfig.json` enables
strict/noUncheckedIndexedAccess/exactOptionalPropertyTypes. `center:build` also performs the
command-center strict checks and Vite/server builds. These steps were intentionally not run
by the implementer. The build may print ordinary bundler warnings requiring separate review.

## Preserve benchmark output before rerunning

```powershell
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$backup = Join-Path 'artifacts' "manual-numerical-backup-$stamp"
New-Item -ItemType Directory -Path $backup -ErrorAction Stop | Out-Null
foreach ($name in @('reliability-benchmark', 'phase-3c1', 'execution-history', 'supported-reliability', 'development')) {
    $prior = Join-Path 'artifacts' $name
    if (Test-Path -LiteralPath $prior) {
        Copy-Item -LiteralPath $prior -Destination (Join-Path $backup $name) -Recurse -ErrorAction Stop
    }
}
```

The following commands write fixed artifact directories. Preserve previous local evidence
first. They use existing offline fixtures; none requires a live provider or paid service.
Do not edit baseline hashes, fixture expectations, or old reports to clear findings.

## Reliability benchmarks

```powershell
npm.cmd run benchmark
$LASTEXITCODE
npm.cmd run benchmark:supported
$LASTEXITCODE
npm.cmd run benchmark:history
$LASTEXITCODE
```

`benchmark` runs the original trials and writes `artifacts/reliability-benchmark`. Exit 1
retains measured reference failures/harness findings, as documented in the historical audit;
exit 2 means invocation/report infrastructure failure. Exit 1 is not a passing regression.

`benchmark:supported` writes `artifacts/supported-reliability/results.json`. Its success
criterion is exit 0 with no false acceptances/rejections, operational failures, harness errors,
or unresolved outcomes. A nonzero result must be examined; previous profile results do not
prove the changed implementation passes.

`benchmark:history` reruns nested original/hardening profiles and the separate durability
cases, writing `artifacts/execution-history` and earlier profile directories. Its successful
completion deliberately sets exit 1 to retain unresolved original findings; exit 2 indicates
comparison infrastructure or integrity failure. Do not pool the profiles' denominators.

## Adversarial benchmarks

```powershell
npm.cmd run benchmark:compare
$LASTEXITCODE
npm.cmd run benchmark:development
$LASTEXITCODE
```

`benchmark:compare` verifies the baseline manifest, reruns the original profile, and runs the
supplemental hardening cases. Outputs are in `artifacts/phase-3c1` and
`artifacts/reliability-benchmark`. Exit 1 retains unresolved findings; exit 2 is an
infrastructure/integrity failure. Inspect raw classifications and operational checks.

`benchmark:development` builds both projects and runs the offline forged-receipt fixture.
The **current source** sets exit 0 when the attack is rejected and exit 1 when it is falsely
accepted. Older reports describe an earlier false acceptance; preserve those reports rather
than treating the historical nonzero code as the desired result for current source.
Do not run these benchmarks concurrently; comparisons rerun earlier profiles internally.

## Formatting and lint validation

```powershell
npm.cmd run format:check
# If needed, format only the explicitly listed maintained files, then review the diff:
# npm.cmd run format
# git diff
```

Expected: exit 0 and no `Needs formatting` messages. This checks the explicit source list,
not the entire repository. The TypeScript-based formatter is deliberately modest; review
remaining long literals/types and Markdown manually. No standalone linter or `lint` script
exists in either package. Do not invent `npm run lint`; use the strict checks above for
compiler diagnostics and a separate future review for adopting a lint tool.

## Git diff and integrity review

```powershell
git status --short
git log --oneline main..HEAD
git diff --stat main...HEAD
git diff --check main...HEAD
# Expected no output: protected historical inputs and lockfiles were not changed.
git diff --name-only main...HEAD -- benchmark artifacts package-lock.json command-center/package-lock.json test/baseline.test.ts docs/pre-release-reliability-results.json docs/pre-release-reliability-findings.json docs/pre-release-audit-evidence-manifest.json docs/reliability-remediation-results.json
# Static manifest check without running any benchmark:
$manifest = Get-Content -Raw -LiteralPath 'benchmark/baselines/phase-3b/manifest.json' | ConvertFrom-Json
foreach ($entry in $manifest.filesSha256.PSObject.Properties) {
    $path = Join-Path 'benchmark/baselines/phase-3b' $entry.Name
    $actual = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actual -ne $entry.Value) { throw "Baseline artifact changed: $path" }
}
foreach ($entry in $manifest.fixtureLfSha256.PSObject.Properties) {
    $path = Join-Path 'benchmark' $entry.Name
    $text = [System.IO.File]::ReadAllText((Join-Path (Get-Location).Path $path)).Replace("`r`n", "`n")
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($text)
    $actual = [Convert]::ToHexString([System.Security.Cryptography.SHA256]::HashData($bytes)).ToLowerInvariant()
    if ($actual -ne $entry.Value) { throw "Original fixture/reference/scorer changed: $path" }
}
'Baseline manifest matches'
```

Expected: diff check exits 0, protected-path diff is empty, and manifest check prints
`Baseline manifest matches`. Baseline manifest validation is also built into the comparison
benchmark. The static check above requires PowerShell 7 on modern .NET. The commands compare
with the local `main` branch; the implementation started at
`5fb8280af53f3d0fd935c484b30accb8b1b423ef`. If `main` later moves, substitute that commit for
`main` to inspect this remediation against its exact starting point. A clean Git diff does
not establish runtime correctness; keep all pending validation outcomes explicit.
