# QLink — AI development workflow

## Source of truth

- Repository: `albewata90/QLink`.
- GitHub code, issues, pull requests, commits and Actions runs are authoritative.
- Read this file, `PROJECT_STATUS.md`, `DEVELOPMENT_LOG.md`, the current README and relevant source/tests before starting work. Do not rely on old chat summaries when repository state is available.

## Working rules

1. Inspect the current branch/head, open issues and PRs, latest commits, relevant files and recent CI before proposing changes.
2. State the problem, affected files, risk and smallest viable plan before implementation.
3. Preserve the existing HTML renderer and working show-control behavior. Prefer targeted patches over rewrites.
4. Do not add unrelated features, refactor unrelated code, or change UI terminology/behavior without a clear requirement.
5. For bug fixes, reproduce the failure where possible, add/adjust a regression test, implement the smallest fix, then run the relevant tests and the full `npm run check`.
6. For Electron behavior, prefer real Electron/Chromium smoke tests over DOM-only mocks. For media/projection behavior, test actual output pixels where feasible.
7. Do not claim a test passed unless its command or GitHub Actions result was observed. Distinguish automated CI verification from hands-on Windows hardware validation.
8. Keep dependency versions pinned. Do not invent a lockfile or modify dependency versions without a reason and successful install/test.
9. Keep version metadata, artifact names, workflow tags, README and release notes synchronized.
10. Update `PROJECT_STATUS.md` and append to `DEVELOPMENT_LOG.md` when work changes project state.

## Approval boundaries

Proceed autonomously with repository inspection, diagnosis, focused bug fixes, tests and documentation updates that are clearly within the request.

Ask before:
- major architecture changes or replacing the HTML engine;
- removing or materially changing existing features;
- introducing paid services, certificates, subscriptions or external infrastructure;
- changing the release strategy or declaring 1.0 stable;
- publishing a release when explicit approval has not been given.

Never expose signing keys, secrets, tokens or credentials in source, commits, artifacts or logs. Never disable Windows Defender/SmartScreen as a workaround.

## Release process

1. Audit open issues and classify each as confirmed defect, planned feature, external dependency or stale bookkeeping.
2. Resolve release blockers and update tests.
3. Run `npm run check` and all relevant Electron smoke tests.
4. Require the Windows GitHub Actions workflow to pass all gates before packaging.
5. Inspect installer and portable artifacts, checksums and release metadata.
6. Keep 1.0 reserved for the first stable release after real-world validation.
7. Provide the user a concise report: changes, commit/PR, test results, artifacts, known limitations and the exact manual checks still required.

## User interaction

The user is not a programmer. Give short, concrete explanations and numbered test steps. Avoid asking them to inspect source code or run terminal commands unless there is no practical alternative. Do not repeat already-known project context unnecessarily.
