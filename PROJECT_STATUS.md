# QLink — Project status

**Last repository audit:** 2026-12-18  
**Default branch:** `main`  
**Latest inspected commit:** `1f8a42d` — 2026-12-10  
**Current Windows candidate:** `0.9.9.9`  
**Release policy:** 1.0 is reserved for the first stable release after practical validation.

## Release publishing

Manual only: Actions → Build QLink Windows → Run workflow on `main`. An existing release is never overwritten.

## Current state

The latest inspected GitHub Actions run for commit `1f8a42d` completed successfully (run #35). All steps passed:
- dependency installation and source integrity checks;
- unit/regression test suite;
- real Electron waveform/cache/Gain/performance smoke test, including a 225 MiB media fixture;
- real Electron Projection Surfaces pixel gate (geometry, masks, feather, editor);
- production shutdown test during an active waveform transfer;
- Windows NSIS installer and portable EXE packaging;
- SHA-256 generation and GitHub Release publication.

This establishes that CI and Windows packaging passed. It does **not** replace hands-on testing on the target Windows PC with the user's actual show, media, MIDI devices, monitors and projector.

## Open GitHub issues

### #19 — Authenticode signing / SmartScreen
Still open and genuinely outstanding. Requires the project owner to choose and activate a trusted code-signing service/certificate and complete any identity verification/costs. Then implement timestamped signing, verify both EXEs in CI, and test downloaded files on Windows 11. Signing alone does not guarantee immediate SmartScreen reputation.

### #20 — Fine-grained control increments
The issue remains open in GitHub, but its body is stale: commit `ca67637` for 0.9.9.7 explicitly reports fixing #20, and the current source history includes the precision-control patch. The issue should be reconciled with the implemented behavior and practical testing rather than treated as an unimplemented feature. Do not close it until the expected controls have been checked in the current build.

No open pull requests were returned by the repository audit.

## Release blockers / next actions

1. **Practical Windows validation:** test 0.9.9.9 with real show files, media, audio routing, MIDI/OSC and the actual projection setup. In particular verify Surface geometry, Include/Outside masks, feather, keystone/warp, Visual audio and synchronized Stop All.
2. **Resolve #19 signing decision:** owner action required before signed distribution can be completed.
3. **Reconcile #20:** validate the fine increments and persistence in the current Windows build; then update/close the issue accurately.
4. **Repository metadata cleanup:** `package.json` currently has `version: 0.9.9`, while `build.buildVersion`, the Windows workflow tag and artifact names are `0.9.9.9`. Align these before the next versioned build.
5. **README refresh:** its top-level heading and several instructions still describe 0.9.9.5, while later sections document 0.9.9.6–0.9.9.8. Update it to reflect the actual current candidate and workflow.

## Candidate for the next release

Do not assign a new version number or publish another release merely to advance the number. The next release should be a focused 0.9.9.x update after the above validation/cleanup and any approved fixes. Keep 1.0 reserved for a stable release.
