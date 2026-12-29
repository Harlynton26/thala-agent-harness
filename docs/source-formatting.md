# Standard source formatting

This dedicated pass starts at `5ef8e34`, preserving all numerical remediation commits. It
adds Prettier **3.6.2**, pinned exactly in root devDependencies and package-lock.json, and
replaces the limited custom TypeScript-printer workflow with standard local Prettier scripts.
There are no new runtime dependencies or changes to existing dependency versions. The
command-center lockfile is unchanged. Installation used `--ignore-scripts --no-audit
--no-fund`; no dependency lifecycle testing or npm audit ran.

## Configuration and scope

`.prettierrc` specifies printWidth 100, tabWidth 2, useTabs false, semi true, singleQuote false,
trailingComma all, and endOfLine lf. `.editorconfig` supplies matching editor settings.
Scoped `.gitattributes` rules retain LF for maintained source while preserving historical
fixture/benchmark rules. `npm.cmd run format` writes and `npm.cmd run format:check` checks
TypeScript, JavaScript, JSX/TSX, CSS, and SCSS source using the local pinned binary.

The ignore file excludes all benchmark source/references/baselines, fixture directories,
`test/baseline.test.ts`, historical reliability audit/comparison scripts, docs and reports,
archived artifacts, generated files, build outputs, dependency trees, third-party code,
local state, and lockfiles. Existing benchmark expectations and evidence are preserved.
The old `scripts/format-source.mjs` is removed from the working tree; Git history retains it.

## Line-length audit

Counts use **strictly greater than** each threshold, measured in Unicode characters per
physical source line without its line ending. The inventory covers tracked `.ts`, `.tsx`,
`.js`, `.jsx`, `.mjs`, `.cjs`, `.css`, and `.scss` files. Generated/dependency/artifact files
are not tracked source and are not counted. Embedded source/fixture strings in maintained
tests count as physical lines; their values and assertions remain unchanged.

The fixed maintained cohort is 110 files and excludes the retired custom formatter in both
snapshots. Its physical lines grow from 11,874 to 32,979 as compact code is expanded.

| Maintained source | Before | After |
| --- | ---: | ---: |
| Lines over 100 | 2,801 | 319 |
| Lines over 120 | 2,101 | 93 |
| Lines over 150 | 1,488 | 22 |
| Lines over 200 | 950 | 9 |
| Longest line | 2,823 | 330 |

For transparency, the whole tracked source inventory includes the excluded historical code.
It changes from 145 to 144 files because the old formatter is deleted.

| All tracked source, including exclusions | Before | After |
| --- | ---: | ---: |
| Lines over 100 | 3,370 | 883 |
| Lines over 120 | 2,576 | 566 |
| Lines over 150 | 1,859 | 392 |
| Lines over 200 | 1,200 | 259 |
| Longest line | 5,738 | 5,738 |

The 34 excluded source files are unchanged: 564 / 473 / 370 / 250 lines exceed 100 / 120 /
150 / 200 respectively. Their 5,738-character maximum is deliberately retained.

## Remaining exceptions and readability review

Every remaining maintained line over 120 was reviewed. There are 50 complete test
descriptions, 35 meaningful strings/templates, seven security patterns (including one regex
encoded as a string), and one SVG path. These values remain intact rather than being split
or renamed to satisfy a formatter preference. Examples include provider setup guidance,
error/security messages, the Content-Security-Policy, redaction/filename regexes, evidence
text, and test names. The longest maintained line is a 330-character Ollama setup string in
`command-center/src/Providers.tsx`.

Three explanatory inline comments in `test/hardening.test.ts` now precede their unchanged
assertions. Nested `JSON.stringify` interpolation in `src/codex-cli.ts` and the target identity
hash interpolation in `command-center/server/changes.ts` are multiline. No literal text,
JSON payload field, hash input, evaluation order, test assertion, UI wording, CSS value,
verification policy, permission, or benchmark expectation was intentionally changed.
Prettier handles all other source expansion, indentation, quote styles, and line wrapping.

## Validation performed and pending

Only formatting checks and `git diff --check` are authorized for this pass. No test case,
comprehensive suite, type checker, build, browser suite, reliability/adversarial benchmark,
or live provider call has been run. Static line counting and diff inspection are audit work,
not evidence of runtime correctness. Numerical test outcomes from the prior remediation
remain historical; this formatting pass does not rerun or supersede them.

## Manual Windows PowerShell 5.1 commands

Run each command separately and inspect `$LASTEXITCODE` immediately after native commands.
No PowerShell 7-only operators, APIs, or scripts are needed below. Commands are verified
against the current root and command-center package scripts. The development Node version
requirement remains >=22, independently of the PowerShell version.

```powershell
Set-Location -LiteralPath 'C:\Users\harly\Documents\Codex\2026-12-20\we-are-building-an-independent-open\outputs\thala-agent-harness'
# Only if a clean locked dependency installation is needed:
npm.cmd ci
npm.cmd --prefix command-center ci

# Formatting checks (these do not execute tests):
npm.cmd run format:check
git diff --check 5ef8e34..HEAD
git status --short

# Targeted numerical source tests, for the owner to run:
npm.cmd run test:numerical

# Full core, server, and UI regression tests:
$env:THALA_TEST_GIT = (Get-Command git).Source
npm.cmd test
npm.cmd --prefix command-center test

# Strict checks and production builds (root output is needed by server imports):
npm.cmd run typecheck
npm.cmd run build
npm.cmd --prefix command-center run typecheck
npm.cmd run center:build
```

Installation, formatting, tests, checks, and builds should each exit 0. Prettier reports
`All matched files use Prettier code style!`; a failure means formatting needs review.
Successful tests should report no failed/cancelled cases. The existing test loader may print
a Node 26 module.register deprecation warning. TypeScript should report no diagnostics.
None of the manual tests/builds above has been executed during this pass.

Before optional benchmarks, preserve prior fixed-path output directories:

```powershell
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$backup = Join-Path 'artifacts' ("formatting-backup-" + $stamp)
New-Item -ItemType Directory -Path $backup -ErrorAction Stop | Out-Null
foreach ($name in @('reliability-benchmark', 'phase-3c1', 'execution-history', 'supported-reliability', 'development')) {
  $prior = Join-Path 'artifacts' $name
  if (Test-Path -LiteralPath $prior) {
    Copy-Item -LiteralPath $prior -Destination (Join-Path $backup $name) -Recurse -ErrorAction Stop
  }
}

# Run serially; some commands internally rerun earlier profiles:
npm.cmd run benchmark
$LASTEXITCODE
npm.cmd run benchmark:supported
$LASTEXITCODE
npm.cmd run benchmark:compare
$LASTEXITCODE
npm.cmd run benchmark:history
$LASTEXITCODE
npm.cmd run benchmark:development
$LASTEXITCODE
```

Original/comparison benchmarks retain exit 1 for documented unresolved findings, while exit 2
indicates invocation/infrastructure/integrity failure. History comparison deliberately sets
exit 1 to retain original findings. These are not passing regression-test results. Supported
profile success requires exit 0 with no false acceptances/rejections, unresolved outcomes,
harness errors, or operational failures. The current development forged-receipt fixture
expects exit 0 for rejection and exit 1 for false acceptance; older reports retain earlier
outcomes. Inspect raw reports rather than interpreting nonzero codes as blanket success.

Review the preserved history and protected paths with:

```powershell
git log --oneline 5ef8e34..HEAD
git diff --stat 5ef8e34..HEAD
git diff --name-only 5ef8e34..HEAD -- benchmark test/fixtures command-center/server/fixtures test/baseline.test.ts scripts/collect-reliability-audit.mjs scripts/compare-reliability-remediation.mjs artifacts docs/pre-release-reliability-results.json docs/pre-release-reliability-findings.json docs/pre-release-audit-evidence-manifest.json docs/reliability-remediation-results.json
# Only the explicitly authorized Prettier dependency addition should appear here:
git diff 5ef8e34..HEAD -- package.json package-lock.json
```

The protected-path command should print nothing. No standalone lint script exists; use
Prettier for formatting and the owner-run strict checks for compiler diagnostics.
