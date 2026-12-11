---
name: verify-stridewood
description: Run Stridewood on the Android emulator and prove a change works the way a player would see it (Maestro flows, screenshots, logcat). Use when asked to run, launch, screenshot or verify the app, to check a UI/animation change in the real app, or before opening a PR. Points to the existing e2e scripts; it doesn't replace them.
---

# Verify Stridewood

A pointer, not a second copy. The recipe lives in `AGENTS.md` §7 (policy, timings) and `e2e/README.md` (flows, sub-flows, writing flows, checks by hand). Read the part you need there; when this file and those disagree, they win.

## 1. Pick the narrowest check

1. Always: `npm run typecheck` and `npm run lint`. Logic changes: `npm test` too.
2. UI or animation change: dry-run first, then run what it picked.
   - `npm run e2e -- -Changed -DryRun` prints the flows this branch needs, why, and the estimate.
   - `npm run e2e:changed` runs them. One screen you know: `npm run e2e -- -Flow 04-city-place` (or a list, comma-separated).
   - A look is enough: `npm run e2e:shot -- -Name <name>` → `e2e-artifacts/shots/<name>.png`.
3. Full suite (`npm run e2e`, ~18 min) only for navigation, store/persistence, root layout, dependency or config changes, or when the user asks. `-Changed` picks it by itself for those.

Before any run, tell the user the estimate (the runner prints it per flow); during it, how far along it is; afterwards, the actual time.

## 2. Launch

`npm run e2e` does it all: boots the `Pixel_10_Pro` emulator, starts this checkout's Metro (`--go`, local, port 8082 or the next free one up to 8099), installs the matching Expo Go, sets `adb reverse`, and turns the animation scales off for the run (`-FullMotion` keeps them on, only for animation changes).
- Just the emulator: `npm run e2e:emulator` (`-- -ColdBoot` when it starts broken or taps get slow; it shuts a running emulator down first).
- Leave port 8081 alone: that's the tunnel server for the user's phone and dev build.
- Never start Metro with `CI=1` (no file watching: Expo Go keeps getting old code).

## 3. Doctor (read-only, before blaming the app)

- `adb devices` lists an `emulator-…` line as `device`. If adb hangs, the usual cause is a closed Metro that Expo Go still uses (`npm run e2e:emulator` clears that tunnel); else `adb kill-server`.
- `curl -s -D - -o /dev/null http://localhost:8082/status` answers, and its `X-React-Native-Project-Root` header is this checkout (the check `run.ps1` makes, a GET). Another worktree's Metro means `run.ps1` will pick another port; that's expected.
- Maestro runs: `maestro --version` (or `%USERPROFILE%\.maestro\bin\maestro.bat`).
- `%TEMP%\stridewood-e2e-motion.txt` exists → a killed run left the animation scales off; the next run restores them first.
- Another Maestro run on the emulator (any checkout) → wait; `run.ps1` refuses to start anyway.

## 4. Drive

- Maestro flows in `e2e/flows/`, selectors by `testID` (`tapOn: { id: buy-pack }`). Every flow passes alone: start with `shared/ensure-open.yaml`, set up state with `shared/ensure-*`. A new flow gets tags and a rule in `scripts/e2e/flow-map.psd1`.
- Don't touch the emulator while a run is going: flows tap screen percentages.
- Maestro's `swipe` can't drive Gesture Handler pans. The pull to refresh, the city press-and-hold drag and chart scrubbing are checked by hand with `adb shell input swipe` / `motionevent` (Git Bash: `MSYS_NO_PATHCONV=1`), exactly as in `e2e/README.md` "Checked by hand".
- Notification taps crash Expo Go itself: check them in the dev build (`builds/stridewood-dev.apk`, Metro with `--dev-client`).

## 5. Evidence

- Each run writes `e2e-artifacts/<timestamp>/`: screenshots, JUnit `report.xml`, logcat. **Look at the screenshots**: a green run isn't proof the UI looks right.
- Show the user a screenshot of the changed screen, and say which checks ran and which didn't (e.g. a gesture checked only by hand, or not at all).
- JS logs: `adb logcat -s ReactNativeJS`.

## 6. Cleanup

- If the user says stop, stop the run you started at once, then make sure no Maestro or `run.ps1` process of yours is left. Find them by command line, never by killing every `java` or `node` (other worktrees and the user's phone server use them).
- A run's `finally` restores the animation scales. If it printed "Animation scales NOT restored", tell the user; the next run restores them.
- Close a Metro you started on 8083–8099 when the worktree is done, then `adb reverse --remove tcp:<port>` (a closed Metro that Expo Go still uses hangs adb). Keep `e2e-artifacts/` (git-ignored).
- Never `adb emu avd snapshot save` (froze the emulator).
