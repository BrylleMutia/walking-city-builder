# End-to-end tests (Android emulator + Expo Go + Maestro)

Scripted flows drive the real app on the Android Studio emulator: tapping tabs, buying a pack, tearing it open with a swipe, placing a building, and restarting the app. Every run saves screenshots, a JUnit report and the JS/crash log.

## One-time setup

- **Android Studio** with an emulator. The default is `Pixel_10_Pro`; any AVD works with `-Avd <name>`.
- **Expo Go on the emulator.** Run `npx expo start --android` once and it installs the version that matches the SDK.
- **Maestro** from the official releases (https://github.com/mobile-dev-inc/maestro/releases). Unzip `maestro.zip` to `%USERPROFILE%\.maestro` and add `%USERPROFILE%\.maestro\bin` to your PATH. The scripts also find it there if it isn't on PATH.

## Running

```bash
npm run e2e                                  # whole suite (see "How long it takes")
npm run e2e -- -Flow 01-tabs.yaml            # one flow
npm run e2e -- -Headless                     # no emulator window
npm run e2e -- -FullMotion                   # keep the emulator's animations on
npm run e2e -- -Avd loro-verification-api35  # another emulator
npm run e2e:emulator                         # just boot the emulator
npm run e2e:shot -- -Name home               # screenshot of whatever is on screen
```

`npm run e2e` boots the emulator if needed and starts its own Metro server on port 8082 (local, never tunnel) if it isn't already running, so it doesn't clash with the 8081 server you use for your phone. It then runs the flows and writes everything to `e2e-artifacts/<timestamp>/`. The exit code is non-zero when any flow fails.

**Don't touch the emulator while a run is in progress.** The flows tap exact screen positions, and a stray tap breaks them.

### Reduced motion (default)

Maestro waits for the screen to stop changing before and after every tap and swipe, and the app's ambient loops (breathing arrows, the carousel, Skia effects) never stop, so each step used to idle until its timeout. `run.ps1` therefore sets the emulator's three animation scales (`animator_duration_scale`, `transition_animation_scale`, `window_animation_scale`) to 0 for the run, which Android reports as reduced motion: most of the app's loops stop (the sealed pack still floats) and Reanimated finishes every spring at once. The old values are put back in a `finally`, and are also saved to `%TEMP%\stridewood-e2e-motion.txt` first, so a run that gets killed is undone by the next one.

The app reads reduced motion once, when its JS starts. `run.ps1` notes Expo Go's pid and the motion mode after each run (`%TEMP%\stridewood-e2e-app.txt`) and restarts the app once before the flows when either differs, so expect ~1 extra minute on the first run after a `-FullMotion` run (and vice versa).

Reduced motion also shows where the app itself mishandles it: entering animations stay invisible (#76), so `11-notifications` and `04-city-place` fail until that is fixed, and the sealed pack keeps floating (#77).

Use **`-FullMotion`** for changes to animation, to see the real thing. With motion on, `03-buy-and-open` fails at a tear or the card flick in most runs: the pack judges a tear by the last move event it handled, and a busy UI thread handles fewer of them (#69, an app bug).

### How long it takes

Measured 2026-12-04 with reduced motion (#71); the same table is in AGENTS.md §7. Each `npm run e2e` call adds ~20 s of setup, plus ~1 min when it restarts Expo Go to switch the motion mode.

| Run | Time | Before #71 |
|---|---|---|
| `00-reset` | 35–55 s (130 s with a cold start) | 100–118 s |
| `01-tabs` | 38 s | 90 s |
| `12-pull-to-refresh` | 29 s | 120 s |
| `02-steps` | 9 s | 41 s |
| `03-buy-and-open` | 58–63 s | 188 s |
| `09-all-packs` | 111 s | 377–386 s |
| `11-notifications` | 60 s with `-FullMotion` (fails with reduced motion until #76) | 35 s |
| the other flows and the full suite | not measured yet (blocked by #76) | full suite ~25 min |

## The flows (`e2e/flows/`)

The flows run in the order set in `config.yaml` and build on each other's state.

| Flow | Checks |
|---|---|
| `00-reset` | Cold-starts Expo Go, loads the project, resets all data via Profile → Testing |
| `11-notifications` | Runs right after the reset (which re-arms the welcome): Home bell shows unread, the welcome row is unread, tapping it opens the walkthrough and marks it read, "Open the shop" goes to the Shop, and the welcome is still read when the list opens again. Reset leaves news alone, so it checks the welcome row's own label (`…, unread, tap to open`), never the total count |
| `01-tabs` | All four tabs render |
| `02-steps` | "Walk +500" raises today's steps and the wallet |
| `03-buy-and-open` | Buy a pack, tear it open, reseal it, tear it again, take the cards out, flick through all 5, summary |
| `04-city-place` | Place a building, select it, return it to the inventory, place it again, zoom |
| `05-persistence` | Kill and relaunch: steps, balance and city survive |
| `06-components` | UI gallery (Profile → Testing): counter, toast stack, bell, delete, password |
| `07-onboarding` | Replay onboarding (Profile → Testing): swipe 3 slides → Get started → name "Bry" (Home greets Bry) → count steps (unavailable on the emulator → test walk) → pick 10k → Skip for now → goal is 10,000 → rename back to Walker from Profile |
| `10-cities` | City switcher: deletes a leftover second city, buys "Town 2" (1,000 Wood after a top-up), builds in it from the shared pool, switches back (first town untouched) and forth, renames it "Harbor Side", deletes it |
| `13-stats` | Profile → "Your stats" card (`open-stats`): the steps chart switches 7D → 30D → 7D (`stats-range-*`, screenshots of both), the page shows the Walking section (lifetime steps, streak, last 30 days, goal days) and Collection & town (set progress, packs), and the back button returns to Profile. The numbers themselves are unit-tested (`logic/stats.test.ts`); tap/drag selection on the chart is checked by hand (`adb shell input swipe` across the bars) |
| `12-pull-to-refresh` | Pages wrapped in the pull-to-refresh still scroll: Home down and up, Shop's pack row and carousel swipe sideways, Profile down and up. The long pull itself needs the manual check below. |
| `09-all-packs` | Shop lists "3 sets"; +3×5,000 test steps for Wood (two 500-Wood packs); buys a Neon Harbor and a Blossom Gardens pack and closes each while still sealed ("Your cards are safe"; `shared/buy-and-close-pack.yaml`, `SET` env; 03 covers the opening); each set's Profile collection shows 1–13 of 13 |

`shared/` holds sub-flows for opening the app, finishing onboarding, resetting it, buying + opening one pack of any set and buying one and closing it right away (`runFlow` with `env: { SET: <set id> }`). `open-app` runs `finish-onboarding` by itself when a fresh install (wiped Expo Go data) starts on the intro slides. It reuses an app that already shows its tabs (or the Wood / goal popup over them) instead of cold-starting it, which saves ~45 s; a caller that needs a real restart passes `env: { COLD: "true" }` (`05-persistence`, `07-onboarding`).

## Writing flows

- Target controls by `testID`. On Android it becomes the view id, so `tapOn: { id: buy-pack }`. Add a `testID` to the control first (`Tap`, `PillButton`, `IconButton` and the others accept one).
- Add `retryTapIfNoChange: false` to any tap that changes game state. Otherwise Maestro may tap again when it thinks nothing happened, and you buy two packs.
- Give every `waitForAnimationToEnd` a `timeout:` (3000 ms here). Without one it waits ~15 s on any screen that keeps animating. It returns as soon as the screen is still, so a longer timeout costs nothing on calm screens.
- Taps and swipes on screens that keep animating (tab bar, the pack, the cards, the Shop rows) get `waitToSettleTimeoutMs: 1500`. Maestro 2.12.1 applies it to the wait before the tap ("Tap aimed via settled hierarchy") as well as the one after.
- Gestures use percentages of the screen. On the Pixel 10 Pro layout, the sealed pack's tear strip is at about 26–36% of the height; once open, the pack has slid down and the strip is at about 36–47%.
- Flows set `MAESTRO_CLI_NO_ANALYTICS` through the scripts, so Maestro sends no usage analytics.

## Checked by hand

Maestro's `swipe` never activates a Gesture Handler pan, but `adb shell input` touches do. Run these in Git Bash with `MSYS_NO_PATHCONV=1`, with the app on Home.

- **Pull to refresh.** Turn on airplane mode first: `adb shell cmd connectivity airplane-mode enable`. In airplane mode every refresh ends with the "You're offline" toast, so you can see whether one ran.
  - A long pull refreshes: `adb shell input swipe 640 714 640 2285 1500`. The toast appears.
  - A short pull doesn't: `adb shell input swipe 640 714 640 1064 600`. No toast.
  - Pulling back below the threshold disarms it. Use `input motionevent DOWN` / `MOVE` in small steps down past the threshold, back up, then `UP`. No toast.
  - Afterwards: `adb shell cmd connectivity airplane-mode disable`.
- **City drag** (press and hold, then drag in the top view): `adb shell input motionevent DOWN/MOVE/UP`.
- **Reminders** (Profile → Notifications). Reset the permission first: `adb shell pm revoke host.exp.exponent android.permission.POST_NOTIFICATIONS` and `adb shell pm clear-permission-flags host.exp.exponent android.permission.POST_NOTIFICATIONS user-set user-fixed`.
  - Profile → Notifications (`notify-settings-open`) opens the sheet. Turn on `notify-toggle`: the Android prompt appears. Allow it: the switch stays on, and `adb logcat -s ReactNativeJS` shows `[reminders] walk-… expiring-…` with the week's ids.
  - Custom… opens the Android time picker; after OK the chip shows the time and the `[reminders]` log moves every `walk-…` to it.
  - "Send a test reminder" in the sheet (fires in ~5 s), then leave the app: "Test reminder" shows in the shade (`adb shell dumpsys notification --noredact | grep "Test reminder"`).
  - Revoke the permission again and reopen the app: the row shows "Off in phone settings" + Open, and no `[reminders]` line is logged.
  - Tapping a reminder crashes **Expo Go** itself (AGENTS.md §8): check taps (Shop opens, from the background and after `adb shell am kill host.exp.exponent`) in the dev build.
