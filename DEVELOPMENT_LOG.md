# QLink — Development log

This is a concise project-level log. Git commits remain the authoritative detailed history.

## 2026-12-27 — Manual release publishing (branch `ci/manual-release`)

- Pushes to `main` test and build but no longer publish. Publishing needs a manual **Run workflow** on `main` and never overwrites an existing release. Version is read from `build.buildVersion`. No app code changed; no release published.

## 2026-12-10 — 0.9.9.7 to 0.9.9.9 candidate

- **0.9.9.7** (`ca67637`): Visual video waveform improvements, synchronized 0.5 s Stop All fade, fine Speed/control increments, native titlebar icon. Commit message reports 48 unit/regression tests and Electron/Chromium MP4/AAC waveform pixel verification; explicitly references fixes #11, #20 and #21.
- **0.9.9.8** (`80acca7`): performance/memory stabilization — lazy media recovery, persistent waveform cache, bounded native analysis, static waveform rendering and safe shutdown.
- **0.9.9.9 candidate** (`ef784fa`): synchronized Stop All regression tests and candidate preparation.
- Projection surfaces: `861169a` adds mask editing in the projection geometry editor; `cea3265` adds an actual Electron Video Output pixel test covering two simultaneous surfaces, subtract/include masks, feather, ellipse mask, editor handles and non-rectangular keystone.
- **CI gate** (`1f8a42d`): requires the projection output pixel test before Windows packaging.

## Latest inspected CI result

GitHub Actions run **48550335014** (run #35), for commit `1f8a42d`, completed successfully on the Windows runner. The source checks, Electron waveform/performance test, projection pixel test, shutdown test, Windows installer/portable packaging, SHA-256 generation and Release publication all passed.

## Outstanding items

- #19: trusted Authenticode signing and SmartScreen reputation; depends on owner selection/activation of a signing identity/service.
- #20: implementation appears present in 0.9.9.7, but GitHub issue remains open and must be reconciled after practical validation.
- Actual Windows/show/projector/MIDI validation remains outside what CI can fully establish.
- Metadata mismatch: package version `0.9.9` vs build/release version `0.9.9.9`.
- README has a stale 0.9.9.5 heading and legacy instructions.

## Logging rule

For each future change, record date, version/branch, commit or PR, user-visible changes, tests run and result, unresolved regressions, and whether a Windows release was actually published. Do not mark a feature complete solely because code was changed.
