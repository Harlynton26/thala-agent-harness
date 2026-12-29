# Contributing to THALA

THALA is a domain-neutral, verification-first harness. Keep acceptance criteria, permissions,
references, and approvals host-controlled. Provider output is a proposal, not proof.

Use Node.js 22 or newer, npm, Git, and Windows PowerShell 5.1 or newer. Install the root and
command-center locked dependencies with `npm.cmd ci` and
`npm.cmd --prefix command-center ci`. Keep dependency lockfiles unchanged unless a dependency
change has been explicitly approved. No live provider access is required for offline tests.

## Local development

- `npm.cmd run test:numerical` runs only numerical source tests through on-demand TypeScript
  transpilation. It does not build dist or perform semantic type checking. This uses the
  existing TypeScript development dependency; Node 26 may print a module.register deprecation
  warning. No production loader behavior is changed.
- `npm.cmd test` builds and runs core regression tests. `npm.cmd --prefix command-center test`
  runs server and UI regressions; build the root first.
- `npm.cmd run typecheck` and `npm.cmd --prefix command-center run typecheck` check strict
  TypeScript configurations. `npm.cmd run center:build` builds both projects.
- See [manual PowerShell validation](docs/numerical-validation-powershell.md) before benchmarks:
  they can overwrite fixed artifact paths and some deliberately retain nonzero findings.

Run only the validation authorized for a task. Numerical remediation was limited to ten
isolated test cases; its comprehensive validation remains for the owner to run.

## Source conventions

Use the repository-local, exactly pinned Prettier 3.6.2 development dependency. From the
repository root in Windows PowerShell 5.1 or newer:

```powershell
npm.cmd ci
npm.cmd run format
npm.cmd run format:check
git diff --check
```

`format` and `format:check` cover maintained TypeScript, JavaScript (including module variants),
React JSX/TSX, CSS, and SCSS throughout the repository. Run them from the root so the local
Prettier binary, `.prettierrc`, and `.prettierignore` are used. The previous custom TypeScript
printer script has been removed; its history remains in Git. No global formatter is needed.

The configuration uses a preferred width of 100, two spaces, no tabs, semicolons, double
quotes, trailing commas wherever supported, and LF endings. `.editorconfig` supplies matching
editor settings; `.gitattributes` keeps maintained source LF on Windows checkouts without
normalizing protected fixture trees. Prettier's width is a preference, not a hard maximum:
retain meaningful strings, test names, URLs, regexes, SVG data, and identifiers intact. Review
lines over 120 rather than splitting values merely to satisfy a length target.

Keep functions clear, related responsibilities separate, and comments concise. Do not change
assertions, security expressions, verification policy, or runtime behavior during formatting.
Review source changes separately from formatter dependency/configuration changes. No
standalone linter is configured; a successful Prettier check establishes formatting only.

The ignore file excludes the entire benchmark tree, all fixture/baseline directories, the
baseline integrity test, historical audit/compare scripts, docs/reports, generated files,
build output, dependencies, third-party code, local state, archived artifacts, and lockfiles.
Do not override those exclusions. Markdown is edited deliberately, with readable paragraphs,
fenced examples, and consistent pipe tables. Dependency updates require separate review;
the pinned Prettier addition and root lockfile update were explicitly authorized for this pass.

See [source formatting](docs/source-formatting.md) for audit statistics, remaining exceptions,
and exact PowerShell 5.1-compatible commands for optional manual validation. The older
numerical-validation document records its original implementation context; the new formatting
instructions supersede its custom-formatter section.

## Verification contributions

Add narrowly focused regressions for input validity, bounds, negative cases, evidence binding,
and independent rejection. [Numerical verification](docs/numerical-verification.md) specifies
the decimal and collection policies and custom verifier extension interface. Keep provider
proposal parsing strict unless a separately reviewed change explicitly authorizes otherwise.
Do not introduce scientific assumptions, new runtime dependencies, permissions, or isolation
claims as part of numerical comparison work.
