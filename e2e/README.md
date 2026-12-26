# End-to-end tests (Android emulator + Expo Go + Maestro)

Scripted flows drive the real app on the Android Studio emulator: tapping tabs, buying a pack, tearing it open with a swipe, placing a building, and restarting the app. Every run saves screenshots, a JUnit report and the JS/crash log.

## One-time setup

- **Android Studio** with an emulator. The default is `Pixel_10_Pro`; any AVD works with `-Avd <name>`.
- **Expo Go on the emulator.** Run `npx expo start --android` once and it installs the version that matches the SDK.
- **Maestro** from the official releases (https://github.com/mobile-dev-inc/maestro/releases). Unzip `maestro.zip` to `%USERPROFILE%\.maestro` and add `%USERPROFILE%\.maestro\bin` to your PATH. The scripts also find it there if it isn't on PATH.

## Running

```bash
npm run e2e                                  # whole suite (see "How long it takes")
npm run e2e -- -Flow 01-tabs.yaml            # one flow (any flow runs alone)
npm run e2e -- -Flow 03-buy-and-open,09-all-packs   # several flows, in this order
npm run e2e:changed                          # the flows this branch's changes need (= -Changed)
npm run e2e:smoke                            # the quick core 00-04 (= -Smoke = -Tags smoke)
npm run e2e -- -Tags pack,city               # every flow with any of these tags
npm run e2e -- -Changed -DryRun              # only print what would run, why, and the estimate
npm run e2e -- -Headless                     # no emulator window
npm run e2e -- -FullMotion                   # keep the emulator's animations on
npm run e2e -- -IgnoreSlow                   # run even when the preflight's taps are slow
npm run e2e -- -Avd loro-verification-api35  # another emulator
npm run e2e:emulator                         # just boot the emulator
npm run e2e:emulator -- -ColdBoot            # shut the running emulator down, boot it without the snapshot
npm run e2e:shot -- -Name home               # screenshot of whatever is on screen
```

`npm run e2e` boots the emulator if needed and starts its own Metro server (local, never tunnel) if it isn't already running, so it doesn't clash with the 8081 server you use for your phone. It then runs the flows and writes everything to `e2e-artifacts/<timestamp>/`. The exit code is non-zero when any flow fails.

**Guest accounts only** (#132). The flows reset the player, spend Wood and delete cities, so the app on the emulator must be a throwaway guest. Before the first flow, `run.ps1` runs `shared/preflight.yaml`: `ensure-open`, which ends in `shared/guest-guard.yaml`, then one tap on the Home tab (artifacts in `guest-check/`, or `cold-start/` when it restarted Expo Go). Signed in to an email account, the run stops there with "Stopped before any flow": sign out (Profile → Account → Sign out) and run again. The server refuses `reset_progress` for email accounts too. On 2026-12-10 a run on a real account wiped it, and the free plan has no backups.

### Run only what a change needs

Pick the smallest tier that proves the change; the full suite is for app-breaking changes or when asked.

| Tier | Command | Time (reduced motion) | When |
|---|---|---|---|
| One flow | `-Flow <flow>` (or a list) | 20 s–3.5 min + ~70 s setup | You know which screen changed |
| Changed | `npm run e2e:changed` | depends on the change, e.g. ~5 min for the pack flows | Picks a PR's flows (`-DryRun`) for the batch test (AGENTS.md §7) |
| Smoke | `npm run e2e:smoke` | ~6 min (calculated) | Shared code (UI kit, runner, a migration) or a quick sanity check |
| Full | `npm run e2e` | ~27 min (calculated) | Navigation, store/persistence, root layout, dependencies or config; `-Changed` picks it by itself for those |

**`-Changed`** collects the files this branch changed since it left `origin/main` (`git diff origin/main...HEAD`), plus uncommitted and untracked files (`-Base <ref>` compares with another ref). It maps each one to flow tags through [`scripts/e2e/flow-map.psd1`](../scripts/e2e/flow-map.psd1), then prints every file with the rule it matched, and every chosen flow with the files that chose it:
- The first rule whose glob matches wins (`**` crosses folders, `*` doesn't, `{a,b}` is either).
- `ALL` runs the full suite: config, dependencies, `_layout.tsx` files, the store and sync, the theme, core kit pieces, `config.yaml`.
- Unit tests, docs and art sources need no flow. When nothing needs a flow, it says so and runs none.
- A changed flow selects itself. A changed sub-flow selects every flow that calls it, directly or through another sub-flow, so `shared/ensure-open.yaml` reaches every flow.
- Add a rule when you add a screen or folder; anything under `src/` that no rule names falls back to `smoke`.

**Estimates.** Before starting, every run prints its flows with an estimate each, plus ~70 s of setup (+~45 s when Expo Go restarts). After the run, it prints each flow's actual time next to its estimate, and the total against the estimate.
- An estimate is the median of that flow's last 5 passing runs in `e2e-artifacts/*/report.xml` since `HistorySince` in `flow-map.psd1` (a date, or a date and time). Older runs timed older flows, so they don't count. Only this checkout's runs are read.
- Without such runs, the estimate comes from the table below, kept in the same file under `Seconds`: the "with other flows" column when several flows run, the "alone" column for one.
- `-DryRun` prints the selection and the estimate without touching the emulator.

**`-FullMotion`.** When a `motion` flow is selected (`03`, `12`), the runner prints a hint. If the change touched animation (springs, gestures, the pack, pull to refresh), run those flows again with `-FullMotion` to see the real motion. See "Reduced motion" below for why it isn't the default.

A subset is passed to Maestro as a list of flow files in `config.yaml`'s order (`-Flow` keeps the order you gave), so it usually keeps going after a failed flow. Maestro 2.12.1 applies `flowsOrder` and its `continueOnFailure: false` only when the selected flows are that list's exact first entries; given the folder and a tag, it would run the rest in folder order. The full suite stops at the first failure.

**Don't touch the emulator while a run is in progress.** The flows tap exact screen positions, and a stray tap breaks them. For the same reason `run.ps1` refuses to start while another Maestro run (from any checkout) is using the emulator.

### One emulator, several checkouts

Every git worktree shares the one emulator, and each needs Metro serving its own code. A Metro counts as this checkout's only when its `/status` reply names this project root (`X-React-Native-Project-Root`). `run.ps1` uses port 8082 when it's free or already this checkout's; otherwise it takes the first port in 8083–8099 that is, or starts Metro on the first free one. Set `E2E_METRO_PORT` to choose a port yourself. Metro started this way keeps running in its own minimized window; close it when you're done with the worktree, then run `adb reverse --remove tcp:<port>`: a closed Metro that Expo Go still uses hangs adb (see "adb timeouts" below; the next run also clears it). A cold start usually answers in 13–26 s; the runner waits up to 5 minutes (`E2E_METRO_TIMEOUT`, in seconds) and prints a line every 30 s. If the window closes first, it stops at once and names the command to run in a terminal to see the error; if time runs out while the window is still open, Metro is still starting: run the same e2e command again, and it reuses that Metro.

After each run `run.ps1` notes Expo Go's pid, the motion mode, the Metro URL and the checkout, the pid of the process listening on the Metro port and the checkout's `git rev-parse HEAD` in `%TEMP%\stridewood-e2e-app.txt`. When any of them differs on the next run (another worktree ran its flows in between, the app was restarted by hand, this checkout's Metro was restarted, or it moved to another commit, e.g. a branch switch), it restarts Expo Go on this checkout's bundle before the flows and says which part changed. Uncommitted edits don't restart it: a running Metro delivers them by Fast Refresh. Before #143 only the first four counted, so a branch switch plus a Metro restart on the same port kept Expo Go on the old bundle. `shared/ensure-open.yaml` reuses any app that shows its tabs, so without this a flow could test another worktree's code.

### Reduced motion (default)

Maestro waits for the screen to stop changing before and after every tap and swipe, and the app's ambient loops (breathing arrows, the carousel, Skia effects) never stop, so each step used to idle until its timeout. `run.ps1` therefore sets the emulator's three animation scales (`animator_duration_scale`, `transition_animation_scale`, `window_animation_scale`) to 0 for the run, which Android reports as reduced motion: most of the app's loops stop (the sealed pack still floats) and Reanimated finishes every spring at once. The old values are put back in a `finally`, and are also saved to `%TEMP%\stridewood-e2e-motion.txt` first, so a run that gets killed is undone by the next one. That file is deleted only once every value is written and reads back as saved. When the emulator can't be reached (frozen, shut down, adb stuck), the run warns, ends with "Animation scales NOT restored" and a non-zero exit even if the flows passed, and keeps the file; the next run restores it before anything else, and refuses to start if it still can't.

**Preflight checks** (#142). Each check stops the run in its first minute with a message that says what to fix, instead of failing flows minutes later in ways that look like app bugs. A healthy run pays ~4 s for them (~0.5 s network, ~3.5 s for the tap).
- **Network.** Right after a boot the emulator can be up before its network is; the app then opens offline and can't tell which account it is on. Before opening the app, `run.ps1` checks that the emulator reaches the game server (`adb shell nc -z -w 3 <host> 443`, the host from `.env`'s `EXPO_PUBLIC_SUPABASE_URL`), retrying for up to 60 s ("Waiting for the emulator's network..."), then stops with "The emulator has no network yet".
- **Expo Go in front** (#209). Maestro drives whatever app is on screen, and an installed Stridewood build (`com.stridewood.app`) has the same `testID`s as Expo Go. So `run.ps1` force-stops that build first ("Closed the installed Stridewood app"; never uninstalled, its data untouched, but its scheduled reminders stay silent until you open it again). After the preflight, anything but Expo Go in front stops the run and is named in the message. Don't open the installed build while a run is going.
- **Offline app.** When the guest check fails, `shared/offline-check.yaml` looks for the Home screen's "Offline" chip. If it shows, `run.ps1` restarts Expo Go once (an app that opened before the network did stays offline until reopened) and checks again; still offline, it says the app is offline instead of suspecting an email account. Either way nothing runs without a confirmed guest.
- **Slow taps.** The preflight's taps are timed (`Get-TapSeconds`). Over 8 s (median) the run stops with "Maestro taps are slow"; `-IgnoreSlow` runs anyway, with a warning.

**Cold boot.** `npm run e2e:emulator -- -ColdBoot` restarts the emulator for real (#141): with one running it prints "Shutting down the running emulator for a cold boot...", sends `adb emu kill`, waits up to 60 s for `qemu-system-x86_64` to exit, then boots without loading the quick-boot snapshot (`-no-snapshot-load`; the snapshot itself is kept). It refuses while a Maestro run uses the emulator, and when adb doesn't answer or qemu won't exit it stops without booting anything, so you never end up with two emulators. Without `-ColdBoot` a running emulator is reused as it is. Before #141, `-ColdBoot` did nothing on a running emulator.

**adb timeouts.** Every adb call goes through `Invoke-Adb` (`common.ps1`), which kills adb after a timeout (15 s for most calls, 20 s for `adb devices`, longer for `install` and `logcat`) instead of waiting forever. A message like "adb devices did not answer within 20 s" means the adb server or the emulator is stuck. The usual cause is a Metro that was closed while Expo Go still used it (#144): Expo Go retries it through the `adb reverse` tunnel, Windows takes ~2 s to refuse each connect to the closed port, and adb waits that out before serving anything else. Every run (and `npm run e2e:emulator`) first removes tunnels to ports nothing listens on (`Clear-StaleReverse`), holding a stuck port open meanwhile, so just running again usually fixes it; by hand: `adb reverse --remove tcp:<port>`. Otherwise run `adb kill-server` (the next adb call starts it again; if that hangs too, end `adb.exe`), or cold-boot the emulator with `npm run e2e:emulator -- -ColdBoot`.

**Slow taps.** After every run `run.ps1` prints the median tap time from the run's `maestro.log` files (`Get-TapSeconds` in `common.ps1`, which reads both the suite's log lines and a single flow's); a healthy emulator taps in ~3–4 s. Over 8 s it prints a yellow warning: the emulator may be degraded. The preflight (above) applies the same limit before the flows and stops the run. On 2026-12-10 every tap took ~12 s on every screen (the device never went idle, so each tap waited out UIAutomator's ~10 s idle timeout), and checks on short-lived text such as the "Your cards are safe" toast failed while the app worked (#138). Cold-boot the emulator (`npm run e2e:emulator -- -ColdBoot`) and run again before reading such failures as app bugs. What's known (#144): in the slow runs even plain asserts took ~1.5 s instead of 0.33 s, so the device as a whole was slow; host load, emulator RAM (it already runs with 4 GB) and restarting Expo Go alone don't explain or fix it, and only a cold boot did. A cold-booted emulator stayed at a 3.1 s median through a full suite plus four runs (~45 min). When a run finds slow taps it saves `slow-diagnostics.txt` (uptime, memory, `top`, Expo Go's memory, host RAM and CPU) in the artifacts: compare one with a healthy emulator's to narrow the cause down.

The app reads reduced motion once, when its JS starts, so `run.ps1` restarts the app once when the motion mode changed (see the stamp above): expect ~1 extra minute on the first run after a `-FullMotion` run (and vice versa).

Reduced motion also showed where the app itself mishandled it: entering animations stayed invisible (#76, fixed), and the sealed pack keeps floating (#77).

Use **`-FullMotion`** for changes to animation, to see the real thing. With motion on, `03-buy-and-open` fails at a tear or the card flick in most runs: the pack judges a tear by the last move event it handled, and a busy UI thread handles fewer of them (#69, an app bug).

### How long it takes

Measured on 2026-12-24 with reduced motion, after #248 (batch test 1, #243); the same table is in AGENTS.md §7. Each `npm run e2e` call adds ~70 s before its first flow starts, or ~115 s when it restarts Expo Go (motion mode or checkout changed): medians of 58 and 64 runs since 2026-12-12.

| Flow | With other flows | Alone |
|---|---|---|
| `00-reset` | 40 s ¹ | 34–63 s (130 s with a cold start) ¹ |
| `11-notifications` | 50 s ¹ | 108 s (resets first) |
| `01-tabs` | 67 s ² | — |
| `12-pull-to-refresh` | 45 s ¹ | 50 s ¹ |
| `02-steps` | 18 s ¹ | 83 s (resets first) ¹ |
| `03-buy-and-open` | 87 s | 96 s |
| `04-city-place` | 85 s | 89 s |
| `05-persistence` | 133 s | 140 s |
| `08-city-top-view` | 68 s | — |
| `09-all-packs` | 132 s | 140 s |
| `10-cities` | 90 s | 97 s |
| `13-stats` | 85 s | 91 s |
| `15-pulls` | 43 s | 51–53 s |
| `16-recycle` | 75 s | 76 s |
| `06-components` | 155 s | 157 s ¹ |
| `07-onboarding` | 205 s | 192 s ¹ |
| `14-city-expand` | 59 s | 66 s |
| `17-delete-account` | 90 s | 96 s |
| **full suite** (`npm run e2e`, 18 flows) | **~27 min**, calculated: the times above plus the setup | |

¹ Not measured on 2026-12-24: the older time, from before that day. `08` has no passing run alone yet; the runner uses 68 s for it. The full suite was last measured on 2026-12-09, with 16 flows: 24 min 18 s.

² Measured on 2026-12-25 (batch test 3, #310); 70 s in the batch test before it. No run alone since it got slower: the runner uses 67 s for that too.

## The flows (`e2e/flows/`)

**Every flow runs alone** (`-Flow`), from a fresh player or after any other flow. Each starts with `shared/ensure-open.yaml` and gets the player it needs from the setup screen (`shared/setup`), nearly always with `fresh`, so it doesn't matter what ran before. What a flow is there to test is still tapped: `00` resets through Profile, `02` walks, `03` and `09` buy their packs in the Shop. Flows that check exact numbers start fresh (`02` and `11` reset by tapping, only when the state isn't fresh) or compare against what they recorded at their start (`03`, `05`, `10`).

Tags in each flow's header group them by area: `home`, `shop`, `pack`, `city`, `onboarding`, `account` (the Profile tab: name, settings), `notifications`, `stats`, `components`, `persistence`, `recycle`, `feedback` (the Recycle page alone), `setup` (uses the setup screen). `smoke` marks the quick core (`00`–`04`), and `motion` marks flows to also run with `-FullMotion` after an animation change (`03`, `12`). `-Tags` / `-Smoke` select by tag (the runner reads the headers and also passes `--include-tags` to Maestro); `-Changed` gets its tags from `scripts/e2e/flow-map.psd1`.

| Flow | Tags | Sets up | Checks |
|---|---|---|---|
| `00-reset` | smoke, home | — | Cold-starts Expo Go if needed, loads the project, resets all data via Profile → Testing |
| `11-notifications` | notifications, home | Resets when the welcome is already read | Home bell shows unread, the welcome row is unread, tapping it opens the walkthrough and marks it read, "Open the shop" goes to the Shop, and the welcome is still read when the list opens again. Reset leaves news alone, so it checks the welcome row's own label (`…, unread, tap to open`), never the total count |
| `01-tabs` | smoke, home, city, shop, account, feedback | — | All four tabs render; the Shop's Pull history icon button (`shop-open-pulls`) opens Pull history and back; Profile's "Send feedback" opens the page and back, without sending |
| `12-pull-to-refresh` | home, shop, motion | Rewinds the Shop's pack row | Pages wrapped in the pull-to-refresh still scroll: Home down and up, Shop's pack row and carousel swipe sideways, Profile down and up. The long pull itself needs the manual check below. |
| `02-steps` | smoke, home | Resets unless at 0 steps and 300 Wood | "Walk +500" raises today's steps and the wallet |
| `03-buy-and-open` | smoke, pack, shop, motion, setup | `wood=300` | Buy a pack, tear it open, reseal it, tear it again, take the cards out, flick through all 5, summary ("Open another" only when one more pack is affordable) |
| `04-city-place` | smoke, city, setup | `fresh`, two Cozy Downtown packs | Preview a building, remove the preview with ✕, build it with a second tap, Undo, build it again with ✓, select it, return it to the inventory, place it again, zoom |
| `05-persistence` | persistence, home, city, setup | `fresh built=1`; walks 500 | Kill and relaunch: the Wood popup reports the walk, and steps, balance and lots built match what they were before |
| `08-city-top-view` | city, setup | `fresh`, two Cozy Downtown packs, `built=1` (stands on lot 7,7) | Top view: move the object three lots right and back, back to 3D |
| `09-all-packs` | shop, pack, setup | `fresh wood=1000` | Shop lists "3 sets"; buys a Neon Harbor and a Blossom Gardens pack and closes each while still sealed ("Your cards are safe"; `shared/buy-and-close-pack.yaml`, `SET` env; 03 covers the opening); each set's Profile collection shows 1–13 of 13 |
| `10-cities` | city, setup | `fresh built=1 wood=1000` | City switcher: buys "Town 2", builds in it from the shared pool, switches back (first town untouched) and forth, renames it "Harbor Side", clears and deletes it |
| `13-stats` | stats, setup | `fresh`, two Cozy Downtown packs, `built=1` (the setup has to walk for the second pack) | Profile → "Your stats" card (`open-stats`): the steps chart switches 7D → 30D → 7D (`stats-range-*`, screenshots of both), the page shows the Walking section (lifetime steps, streak, last 30 days, goal days), Collection & town (set progress, packs) and All time, and the back button returns to Profile. The numbers themselves are unit-tested (`logic/stats.test.ts`); tap/drag selection on the chart is checked by hand (`adb shell input swipe` across the bars) |
| `15-pulls` | pack, stats, setup | Resets, then buys two Cozy Downtown packs, then a Neon Harbor one, through `shared/setup` | Shop → "Pull history": newest pack first, one header per pack, Next / Previous, the set filter |
| `16-recycle` | city, shop, recycle, setup | `fresh spares=1` | Profile's "N spares" chip opens the page; the City's "Recycle" chip opens it on the picked item; stepper, cancel; then a real recycle: the balance grows by exactly the Wood the dialog promised |
| `06-components` | components | — | UI gallery (Profile → Testing): counter, toast stack, bell, delete, password |
| `07-onboarding` | onboarding, account | A real restart | Replay onboarding (Profile → Testing): tap the opening scene → swipe 3 slides → Get started → name "Bry" (Home greets Bry) → count steps (unavailable on the emulator → test walk) → pick 10k → Skip for now → goal is 10,000 → rename back to Walker from Profile |
| `17-delete-account` | account, setup | `fresh`, two Cozy Downtown packs: cards and steps to lose | Profile → Settings → Delete account: cancel keeps everything, confirm deletes the guest on the server and shows the opening scene; after onboarding a new guest has 0 steps and no cards. It replaces the emulator's guest, so a tester flag set on it by hand is gone, and it runs last in the suite |

### Sub-flows (`shared/`)

| Sub-flow | Does |
|---|---|
| `ensure-open` | Brings the app up on its tabs and closes the Wood / goal popups. It reuses an app that already shows its tabs (or a popup over them) instead of cold-starting it, which saves ~45 s; `env: { COLD: "true" }` forces a real restart (`05`, `07`), `KEEP_HAUL: "true"` leaves the Wood popup open. Runs `finish-onboarding` when a fresh install (wiped Expo Go data) starts on the intro slides. |
| `preflight` | Only for `run.ps1`, once before the flows: `ensure-open` (with the guest guard), then one tap on `tab-index` to time the emulator (#142). |
| `offline-check` | Only for `run.ps1`, after a failed guest check: passes when Home shows the "Offline" chip (`connection-chip`). |
| `guest-guard` | Waits for the tab bar's `account-kind-guest` / `account-kind-email` (up to 30 s, until the app has checked its session) and fails unless it's a guest. Runs at the end of `ensure-open`, so every flow checks it before touching anything. |
| `fresh-player` | Profile → Testing → Reset all data (0 steps, 300 Wood, no cards, empty city, unread welcome). ~30 s and wipes everything, so only for flows that check exact fresh numbers, and only when the state isn't fresh. |
| `setup` | `env: { RECIPE: "fresh packs=neon-harbor built=1 spares=1 wood=1100" }`: opens the dev-only setup screen (`src/app/dev/setup.tsx`) with a link; the screen gets the player ready through the store and says "Ready" once the server has confirmed it (~10 s for a reset and three packs). Leave out what the flow doesn't need: `fresh` resets, `packs` buys in the order given, the other three do nothing when already true. A failure stops the flow at once and its reason is in the report. The Wood it needs comes from steps, capped at 60,000 a day (~6,000 Wood); `fresh` starts that count again. Ends on Home. |
| `open-set` | `env: { SET: <set id> }`: Shop → that set's page, rewinding the Booster packs row first. |
| `buy-and-close-pack` | Buys one pack of `SET` in the Shop and closes it sealed (`09`). |
| `close-goal-reached`, `finish-onboarding` | Close the daily-goal popup and the streak card after it, if they're up; walk through onboarding with defaults. |

## Writing flows

- **A flow must pass alone.** Start it with `runFlow: shared/ensure-open.yaml`, then set up what it needs with `shared/setup.yaml` (one recipe, starting with `fresh` unless the flow must keep the player it finds). The City tab stays open behind the setup, so a card picked earlier, the camera and the scroll position survive a reset: before tapping the map, put the card down and recenter (`04`, `08`). Prefer recording a value (`copyTextFrom` + `evalScript: ${output.x = maestro.copiedText}`) and comparing against it over asserting a number only a fresh player has. Leave the app as other flows expect it: tabs open, the first city active, nothing half-done.
- Give every flow area tags (`tags:` above the `---`), and add `smoke` only to quick core flows. A new area or screen folder also gets a rule in `scripts/e2e/flow-map.psd1`, so `-Changed` finds its flow, and a new flow gets a row in that file's `Seconds` (and in the table above).
- Conditions (`runFlow: when:`, `repeat: while:`) check what **is** visible. A `visible` condition answers in ~0.3 s either way, but a `notVisible` one that turns out false first waits ~7 s for the element to leave (Maestro 2.12.1). For "when X is missing", set a flag in a `visible` branch (`evalScript: ${output.found = true}`) and test it with `when: { true: ${!output.found} }`.
- A `formSheet` (the cities sheet, notification settings) doesn't hide the screen under it from Maestro: a check on something of that screen passes while the sheet is still open. Prove a sheet closed by waiting until one of **its own** elements is gone (`extendedWaitUntil: notVisible: { id: cities-close }`).
- A `formSheet` can sit at its full-height detent (the keyboard leaves it there in some runs, or a drag does), and there its header (✕) is under the toasts, which are pinned to the top of the screen. A toast up at that moment takes the tap (#103), so a sheet that toasts and stays open must either wait to show it until it closes (`10-cities` drags its sheet to full height to keep that covered) or have no full-height detent, like the Reminders sheet (#110; `11-notifications` tries to drag it up, toasts and closes it with one tap).
- Target controls by `testID`. On Android it becomes the view id, so `tapOn: { id: buy-pack }`. Add a `testID` to the control first (`Tap`, `PillButton`, `IconButton` and the others accept one).
- Give a `scrollUntilVisible` that leads to a tap or a screenshot `centerElement: true` (#310). Without it, it stops as soon as a few pixels show, and the tap lands on the screen's edge; `visibilityPercentage` doesn't help, because Android reports only the visible part of an element, which then counts as 100%. Something at the very start or end of a page can't be centred (Maestro tries five more swipes, then goes on): leave `centerElement` out there and add one `scroll` (down) or `swipe: { direction: DOWN }` (up) instead. At the top this is needed, because a button under the status bar counts as visible too.
- Check typed text in the field itself before sending it: the first letters can get lost while the keyboard opens, even when the field already has focus (#310). Put `eraseText`, `inputText` and an `extendedWaitUntil` on the field's `id` and full `text` in a `retry` (`10-cities`).
- Add `retryTapIfNoChange: false` to any tap that changes game state. Otherwise Maestro may tap again when it thinks nothing happened, and you buy two packs.
- Give every `waitForAnimationToEnd` a `timeout:` (3000 ms here). Without one it waits ~15 s on any screen that keeps animating. It returns as soon as the screen is still, so a longer timeout costs nothing on calm screens.
- Taps and swipes on screens that keep animating (tab bar, the pack, the cards, the Shop rows) get `waitToSettleTimeoutMs: 1500`. Maestro 2.12.1 applies it to the wait before the tap ("Tap aimed via settled hierarchy") as well as the one after.
- A message closes after 4 s, and a tap on its button (Undo) needs ~1.5 s just to aim, whatever the settle limit; the limit only cuts the slow cases. So give both the tap that brings the message up and the one on its button `waitToSettleTimeoutMs: 500`, with at most one quick `assertVisible` between them (`04`, `08`). An `assertNotVisible` there takes ~1 s (#254).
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
- **Hold to move** (#315), in both views, with a building's preview up. `DOWN` on it, wait over 0.6 s, `MOVE` in small steps, `UP`: a ring fills around the finger, the building follows it and lands as a preview, with "N lots built" unchanged. `UP` after 0.3 s: the ring drains and nothing is built. `MOVE` right after `DOWN`: the map pans. `UP` off the lawn: the preview goes back.
- **Pack loading** (#115): a frame Maestro can't catch. With full motion, open a set page with enough Wood, then tap Buy pack and take a burst of screenshots on the device: `adb shell 'input tap <buy-pack x> <buy-pack y>; i=0; while [ $i -lt 20 ]; do screencap -p /sdcard/b$i.png; i=$((i+1)); done'`, then `adb pull` them (about 0.5 s apart on the emulator). No frame may show the pack's labels without its art, or card text through the pack, or the Wood pill's round chip without its log (#117; the same chip is on Home, Shop and City and on priced buttons). Take the Buy button's bounds from `adb shell uiautomator dump` (`buy-pack`).
- **Reminders** (Profile → Notifications). Reset the permission first: `adb shell pm revoke host.exp.exponent android.permission.POST_NOTIFICATIONS` and `adb shell pm clear-permission-flags host.exp.exponent android.permission.POST_NOTIFICATIONS user-set user-fixed`.
  - Profile → Notifications (`notify-settings-open`) opens the sheet. Turn on `notify-toggle`: the Android prompt appears. Allow it: the switch stays on, and `adb logcat -s ReactNativeJS` shows `[reminders] walk-… expiring-…` with the week's ids.
  - Custom… opens the Android time picker; after OK the chip shows the time and the `[reminders]` log moves every `walk-…` to it.
  - "Send a test reminder" in the sheet (fires in ~5 s), then leave the app: "Test reminder" shows in the shade (`adb shell dumpsys notification --noredact | grep "Test reminder"`).
  - Revoke the permission again and reopen the app: the row shows "Off in phone settings" + Open, and no `[reminders]` line is logged.
  - Tapping a reminder crashes **Expo Go** itself (AGENTS.md §8): check taps (Shop opens, from the background and after `adb shell am kill host.exp.exponent`) in the dev build.
- **TalkBack** (#162, what a screen reader says). `adb shell input` taps and swipes skip TalkBack, so they move the app but never the focus; TalkBack's gestures need the emulator's own touch events.
  - Turn TalkBack on: `adb shell settings put secure enabled_accessibility_services com.google.android.marvin.talkback/com.google.android.marvin.talkback.TalkBackService` and `adb shell settings put secure accessibility_enabled 1`. Close its "send you notifications?" dialog with `adb shell input keyevent KEYCODE_BACK` (once; a second BACK leaves the screen). To read what it says, turn on TalkBack settings → Visual → **Display speech output** (`adb shell am start -n com.google.android.marvin.talkback/com.android.talkback.TalkBackPreferencesActivity`, then an `input tap` on its switch): each phrase shows in a panel near the bottom, ~88–93% down the screen, to crop from a `screencap`.
  - Touches go through `adb emu event send`, **one call per packet**, numeric codes only, each ending `0:0:0`, no `BTN_TOOL_FINGER` and no hold. Coordinates are in the touchscreen's 0–32767 range: X = x × 32767 / width, Y = y × 32767 / height (`Pixel_10_Pro`: 1280 × 2856). Down: `adb emu event send 3:47:0 3:57:7 1:330:1 3:58:50 3:53:<X> 3:54:<Y> 0:0:0`; each move: `adb emu event send 3:53:<X> 3:54:<Y> 0:0:0` (~6 steps); up: `adb emu event send 3:57:-1 1:330:0 0:0:0`.
  - Swipe right (x 200 → 1000 at y 1500) = next item, left = previous. Swipe down then up in one stroke steps the reading control forward (… Words, Lines, Paragraphs, Headings, Controls, Links …), up then down steps it back; with **Headings** selected, swipe down (y 1200 → 1700) / up jumps to the next / previous heading ("No next heading" at the end). Wait ~1.5–2.5 s before each screenshot: while TalkBack scrolls the page, a quicker one shows the phrase before. A lone tap didn't move the focus on the Stats page.
  - Activate things with plain `adb shell input tap` (it skips TalkBack). `adb shell uiautomator dump --compressed` lists every focusable view's `content-desc` (on screen only): a quick check of labels without listening.
  - Afterwards: `adb shell settings delete secure enabled_accessibility_services`, `adb shell settings put secure accessibility_enabled 0`, and turn Display speech output off again.
