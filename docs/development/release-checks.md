# Release checks

After installing the pinned toolchains and dependencies, use the same commands
locally and in CI:

```sh
bash scripts/check-release.sh core
bash scripts/check-release.sh fixtures artifacts/new-release-check
```

Core runs workspace build and regressions, Rust formatting, Clippy and tests,
and Python lint and tests. The renderer-dependent Python test is skipped in
core and exercised in fixtures. Fixtures builds the release renderer, checks
the generated-font PDFs and M1 regression, and produces the A4 review packet.
It requires qpdf and Poppler. The output directory must be new.

The existing GitHub Actions workflow now has a manual dispatch option.
Selecting the fixture input runs the native integration and PDF verification
in that workflow. Push and pull request events retain the standard runner,
workflow timeout and infrastructure smoke. No manual run was triggered.
GitHub denied access to the run list from this environment, so hosted CI
results are unverified.

## Release acceptance

- Local checks and the owner-authenticated [readiness probe](service-readiness.md)
  provide repeatable evidence. Run the capture and browser smoke and
  [recovery drill](local-recovery.md) against the candidate services.
- Review the [print packet](print-review.md) and obtain actual print approval.
  The generated review index records approval as pending.
- A private candidate can use an existing authorized Linux host with PostgreSQL,
  Redis, private object storage and the isolated capture runtime. Keep the API
  and web entry point bound to loopback and use an authorized private access
  path. An existing host and that access path have yet to be selected.
- Before claiming delivery, test the exact release revision on the selected
  host, verify unauthorized access is denied, and record the verified private
  URL and recovery procedure. No hosted release was attempted in this batch.

## Observed local run

On 18 November 2026 the initial release command failed because the entry point
was absent. After implementation, core passed 25 Node tests, 7 Rust tests, and
6 Python tests with the expected renderer-only skip. Fixtures then ran all 7
Python tests, validated the 8-page M1 PDF, and generated a second print packet
with 10 pages including the three-page generated-font export. qpdf 12.2.0 and
Poppler verified the exports. A repeat pointed at an existing output directory
was refused before the tool wrote to it.
