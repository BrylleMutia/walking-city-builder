---
name: deslop
description: Remove AI-generated code slop from this branch's changes and bring them in line with Stridewood's conventions (AGENTS.md). Use after building a feature or fix and before opening a PR, or when the user says "deslop", "remove slop", "clean up the AI code" or "tidy this branch". Only touches lines the branch changed; keeps behaviour the same.
---

# Deslop (Stridewood)

Adapted from Cursor's `deslop` skill ([cursor/plugins](https://github.com/cursor/plugins/tree/main/cursor-team-kit/skills/deslop), MIT License, Copyright (c) 2026 Cursor). The Stridewood rules below are ours.

Check the branch's diff against `main` and remove AI-generated slop it introduced. AGENTS.md is the yardstick for "inconsistent with the codebase": read the sections a file touches before calling something slop.

## 1. Find the changes

- `git diff origin/main...HEAD` plus uncommitted and untracked files (`git status --short`), the same set `npm run e2e:changed` uses.
- Work only on **lines the branch added or changed**. Slop that was already on `main` is out of scope: mention it in the summary (or suggest an issue), don't fix it here.
- Skip generated and historical files: `android/`, `src/lib/database.types.ts`, `supabase/migrations/` (applied history: a cleanup there would need a new migration), lockfiles, `assets/`.
- Read each changed file in full, not just the hunk, so a judgement about "local style" is based on the file.

## 2. Remove

- **Comments that say *what*, not *why*.** AGENTS.md §5: comments explain constraints and non-obvious maths. Drop narration (`// set the state`, `// loop over items`), restated names, changelog-style notes (`// added for #42`, `// new:`) and commented-out code.
- **Defensive code on trusted paths.** `?.` / `?? fallback` / `if (!x) return` on values the types and callers already guarantee; try/catch around code that can't throw or whose error should surface; duplicate validation of data the store or a pure function has already checked.
- **Type escapes.** `as any`, `as unknown as T`, `@ts-ignore` / `@ts-expect-error`, non-null `!` used only to quiet the compiler. Fix the type instead; if that needs a real change, keep the escape and list it.
- **Deep nesting** that early returns or a small pure helper would flatten.
- **Leftovers.** `console.log`, unused imports, variables, exports and helpers the branch added, single-use wrappers that only forward their arguments, and new files nothing imports.
- **Over-generalisation.** Options, params or config nobody passes; abstractions with one caller.

## 3. Fix when the change is mechanical and local (otherwise list it)

These break AGENTS.md conventions. Fix them when the fix is a few lines in the changed code; when it reaches further, list it in the summary instead:

- Raw `Pressable` / `Touchable*` / `Gesture.Tap` for a press → `Tap` or a kit button (§5).
- Hard-coded theme colours, radii or font families → `tokens.json` / `tokens.ts` (add a token if one is missing).
- Plain `Text` or font/colour classes on text → `AppText` with `weight` and `tone`; `fontWeight` combined with a custom `fontFamily`.
- `elevation` / `shadowOpacity` → `cardShadow` / `barShadow`.
- Ad-hoc `stiffness` / `damping` / `.springify()` / shared entering builders → `SPRING.*`, `popIn()` / `riseIn()` / `fadeIn()` / `entrance()` from `src/theme/motion.ts`.
- `sharedValue.value = x` in JS handlers → `.set(x)`.
- `useGameStore()` without a selector → a narrow selector (`useShallow` for several fields).
- A top-level `import` of `expo-notifications`, `expo-audio` or `react-native-health-connect` → the lazy `require` pattern in `lib/notify.ts`, `lib/sound.ts`, `lib/healthSteps.ts`.
- New non-ASCII characters in `scripts/e2e/*.ps1` (must stay pure ASCII).

## 4. Keep (these look like slop but are deliberate)

- **try/catch around lazy native `require`s** and the "fails silently" wrappers in `src/lib/` (`healthSteps.ts`, `notify.ts`, `sound.ts`, `haptics.ts`): without them the app crashes in Expo Go (AGENTS.md §2, §8).
- **`isRunningInExpoGo()` guards** and Expo Go fallbacks.
- **Validation of untrusted data:** the persisted cache (`state/cache.ts` `migrateCache` / `merge` / sanitizers), server JSON mapping (`state/serverState.ts`, `state/statsState.ts` `toPlayerStats`, `state/notifications.ts`), route allow-lists (`reminderRoute`). Server answers and old caches are not trusted paths.
- **Network resilience:** `fetchWithTimeout`, offline queues (`pendingCity`, `profilePending`, `notificationsReadPending`, `pushNews`/`pushSent`), `localGen` / `statsGen` guards against late answers, `delivered_late` handling.
- **Comments that carry a constraint:** why-comments, Rare UI credit comments (licence, §6), the comment beside every spring that is an exception to `motion.ts`, notes on platform quirks, cache versions and migrations.
- **`__DEV__` guards**, `testID`s, `accessibilityLabel`s, reduced-motion branches, `memo` on Skia components.
- Anything a unit test or e2e flow depends on (search for the identifier before removing it).

## 5. Guardrails

- Keep behaviour unchanged unless fixing a clear bug; name any such bug in the summary.
- Prefer minimal, focused edits over broad rewrites. No renames or moves the branch didn't already make.
- Use the editor tools (files are UTF-8; AGENTS.md §8).
- Afterwards run `npm run typecheck` and `npm run lint`, plus `npm test` if logic changed. For UI files, run `npm run e2e:changed -- -DryRun` and follow the testing policy in §7 (state estimates first).

## 6. Summary

1–3 sentences on what was removed or fixed, then a short list of anything left on purpose (convention breaks too big to fix here, type escapes kept, slop from `main` worth an issue). Don't commit; the user or `gh-pull` does that.
