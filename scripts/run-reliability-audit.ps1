#Requires -Version 7.0
param([string]$OutputDirectory = ("artifacts/reliability-audit-" + (Get-Date -Format 'yyyyMMdd-HHmmss')))
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$auditOutput = [System.IO.Path]::GetFullPath((Join-Path $projectRoot $OutputDirectory))
$artifactPrefix = (Join-Path $projectRoot 'artifacts') + [System.IO.Path]::DirectorySeparatorChar
if (-not $auditOutput.StartsWith($artifactPrefix, [System.StringComparison]::OrdinalIgnoreCase) -or (Test-Path -LiteralPath $auditOutput)) { throw 'Use a fresh output directory inside repository artifacts/.' }
$sourceChanges = @(git -C $projectRoot status --porcelain -- src benchmark test command-center examples)
if ($LASTEXITCODE -ne 0 -or $sourceChanges.Count -ne 0) { throw 'Commit/review source changes before auditing an implementation identity.' }
New-Item -ItemType Directory -Path $auditOutput | Out-Null
$prior = Join-Path $auditOutput 'prior-reports'
New-Item -ItemType Directory -Path $prior | Out-Null
Push-Location $projectRoot
try {
  foreach ($name in @('reliability-benchmark','phase-3c1','execution-history')) {
    if (Test-Path "artifacts/$name") { Copy-Item "artifacts/$name" (Join-Path $prior $name) -Recurse }
  }
  $preservedFiles = @{}
  $paths = @(git ls-files benchmark test/baseline.test.ts command-center/server/fixtures/development-adversarial.ts)
  if ($LASTEXITCODE -ne 0) { throw 'Unable to enumerate preserved inputs.' }
  foreach ($path in $paths) { $preservedFiles[$path] = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant() }
  @{commit=(git rev-parse HEAD);files=$preservedFiles} | ConvertTo-Json -Depth 5 | Set-Content (Join-Path $auditOutput 'preservation-before.json')
  npm run center:build *> (Join-Path $auditOutput 'build.log')
  if ($LASTEXITCODE -ne 0) { throw 'Strict build failed; log retained.' }
  $codes = @{}
  node dist/benchmark/run.js *> (Join-Path $auditOutput 'original.log')
  $codes.original = $LASTEXITCODE
  Copy-Item artifacts/reliability-benchmark (Join-Path $auditOutput 'original') -Recurse
  node dist/benchmark/compare.js *> (Join-Path $auditOutput 'adversarial.log')
  $codes.adversarial = $LASTEXITCODE
  Copy-Item artifacts/phase-3c1 (Join-Path $auditOutput 'adversarial') -Recurse
  Copy-Item artifacts/reliability-benchmark (Join-Path $auditOutput 'adversarial-original-rerun') -Recurse
  node dist/benchmark/history-compare.js *> (Join-Path $auditOutput 'durability.log')
  $codes.durability = $LASTEXITCODE
  Copy-Item artifacts/execution-history (Join-Path $auditOutput 'durability') -Recurse
  Copy-Item artifacts/phase-3c1 (Join-Path $auditOutput 'durability-nested-adversarial') -Recurse
  Copy-Item artifacts/reliability-benchmark (Join-Path $auditOutput 'durability-nested-original') -Recurse
  node command-center/server-dist/fixtures/development-adversarial.js *> (Join-Path $auditOutput 'forged-receipt.json')
  $codes.forgedReceipt = $LASTEXITCODE
  node --test --test-concurrency=1 dist/test/*.test.js *> (Join-Path $auditOutput 'core-tests.log')
  $codes.core = $LASTEXITCODE
  node --test --test-concurrency=1 command-center/server-dist/development.test.js command-center/server-dist/wavelab-verifier.test.js *> (Join-Path $auditOutput 'development-tests.log')
  $codes.development = $LASTEXITCODE
  if (-not $env:THALA_TEST_GIT) { $env:THALA_TEST_GIT = (Get-Command git).Source }
  node --test --test-concurrency=1 command-center/server-dist/*.test.js *> (Join-Path $auditOutput 'server-regression.log')
  $codes.server = $LASTEXITCODE
  Push-Location command-center
  try {
    npm exec -- vitest run *> (Join-Path $auditOutput 'ui-regression.log')
    $codes.ui = $LASTEXITCODE
  } finally { Pop-Location }
  $codes | ConvertTo-Json | Set-Content (Join-Path $auditOutput 'exit-codes.json')
  if ($codes.original -gt 1 -or $codes.adversarial -gt 1 -or $codes.durability -gt 1 -or $codes.forgedReceipt -ne 0 -or $codes.core -ne 0 -or $codes.development -ne 0 -or $codes.server -ne 0 -or $codes.ui -ne 0) { throw 'An infrastructure/regression failure occurred; inspect every retained log before interpreting results.' }
  node scripts/collect-reliability-audit.mjs $auditOutput (Join-Path $auditOutput 'results.json')
  if ($LASTEXITCODE -ne 0) { throw 'Collection/integrity check failed.' }
  Write-Output "Assessment results: $auditOutput/results.json (benchmark findings remain; this is not a release pass)."
} finally { Pop-Location }
