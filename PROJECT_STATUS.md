# QLink — Project status

**Last repository audit:** 2026-12-18  
**Default branch:** `main`  
**Latest inspected commit:** `1f8a42d` — 2026-12-10  
**Current Windows candidate:** `0.9.9.9`  
**Release policy:** 1.0 is reserved for the first stable release after practical validation.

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

### #20 — Fine-grained control increments
The issue remains open in GitHub, but its body is stale: commit `ca67637` for 0.9.9.7 explicitly reports fixing #20, and the current source history includes the precision-control patch. The issue should be reconciled with the implemented behavior and practical testing rather than treated as an unimplemented feature. Do not close it until the expected controls have been checked in the current build.

No open pull requests were returned by the repository audit.

## Release blockers / next actions

1. **Practical Windows validation:** test 0.9.9.9 with real show files, media, audio routing, MIDI/OSC and the actual projection setup. In particular verify Surface geometry, Include/Outside masks, feather, keystone/warp, Visual audio and synchronized Stop All.
2. **Reconcile #20:** validate the fine increments and persistence in the current Windows build; then update/close the issue accurately.
3. **Version metadata:** `package.json` keeps `version: 0.9.9` because npm versions allow only three numbers; the release version `0.9.9.9` is set by `build.buildVersion`, the workflow tag and artifact names.

## Candidate for the next release

Do not assign a new version number or publish another release merely to advance the number. The next release should be a focused 0.9.9.x update after the above validation/cleanup and any approved fixes. Keep 1.0 reserved for a stable release.
