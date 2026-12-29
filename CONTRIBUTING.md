# Contributing to THALA

THALA is a domain-neutral, verification-first harness. Keep acceptance criteria, permissions,
references, and approvals host-controlled. Provider output is a proposal, not proof.

Use Node.js 22 or newer, npm, Git, and PowerShell 7 on Windows. Install the root and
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

Prefer roughly 100-character lines, clear names, explicit multiline conditions, and concise
comments that explain policy or trust boundaries. Keep related functions small and separate.
The focused formatter uses the existing TypeScript printer (four-space indentation) plus
AST-aware logical-condition wrapping and named-import wrapping. It is intentionally limited
to the explicit list in `scripts/format-source.mjs`; it is not a full repository formatter or
a linter and does not enforce a hard width for literals, unions, or complex expressions.
Keep the formatter version tied to the locked TypeScript toolchain.

Use `npm.cmd run format` to format that list and `npm.cmd run format:check` to check it.
Review the resulting diff. Additional source files require deliberate review before extending
the list. Markdown uses readable paragraphs, fenced examples, and consistent pipe tables;
review it manually. No standalone lint tool/script is configured.

Never mechanically format generated artifacts, machine-generated reports, third-party code,
lockfiles, benchmark source/fixtures/baselines, hash-protected tests, or historical audit
evidence. The focused list excludes them. Keep formatting-only commits separate from
functional changes; preserve historical failures and references rather than editing them to
make validation appear green.

## Verification contributions

Add narrowly focused regressions for input validity, bounds, negative cases, evidence binding,
and independent rejection. [Numerical verification](docs/numerical-verification.md) specifies
the decimal and collection policies and custom verifier extension interface. Keep provider
proposal parsing strict unless a separately reviewed change explicitly authorizes otherwise.
Do not introduce scientific assumptions, new runtime dependencies, permissions, or isolation
claims as part of numerical comparison work.
