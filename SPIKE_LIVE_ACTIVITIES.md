# SPIKE — Phase 3 Step 2: Live Activities for LLT timers

**Status: spike, NOT for merge.** This branch proves the approach on a
physical device before the full implementation is approved. Spec:
`LANDOS_WORLD_PHASE3_STEP2_SPEC.md` (incl. Chief's 2026-12-01 amendments).

## Selected approach: minimal project-owned bridge (no new dependency)

Evaluated against the timer use case (title + countdown, start / update /
end, one activity at a time):

- **`@ciabosoftwaresolutions/capacitor-live-activities` 1.1.0** —
  DISQUALIFIED on evidence: the package ships **no `Package.swift`**
  (CocoaPods-era layout only), so it cannot join this project's
  SPM-based Capacitor 8 iOS build without hand-wiring; it also carries
  push-token / push-to-start machinery that is explicitly out of scope.
- **`@capgo/capacitor-live-activities` 1.3.3** — viable and SPM-ready,
  but it is a JSON layout engine: the extension links their renderer
  module, activities carry whole layout documents, and image support
  runs through an App Group. Far more surface than "title + countdown"
  needs, and the App Group cuts against the no-new-capabilities rule.
- **Project-owned bridge (CHOSEN)** — ~150 lines of Swift we own and can
  audit (Step 1's lesson: third-party plugin behavior caused three
  failed rounds): a `CAPPlugin` in the App target
  (`LLTTimerLiveActivityPlugin`), a `BridgeViewController` that
  registers it, a shared `LLTTimerActivityAttributes` (purpose, title,
  startedAt; dynamic `endsAt` only), and our own widget extension.
  Zero new dependencies, no App Group, no push, `cap sync` untouched.

## What this branch contains

- `js/lee-lee-pre-meal-timer.js` — a second, independent mirror beside
  the Step 1 notification mirror: own serialized queue, same
  revalidation discipline, failure-swallowing throughout. Start /
  update / end follow the timer; `reconcileLiveActivity()` runs on load
  and on foreground return. Step 1 code paths are byte-identical.
- `ios/App/App/LLTTimerLiveActivityPlugin.swift` — start (idempotent,
  replaces any other activity, `staleDate = endsAt`), update (no-op
  when no activity exists), end (immediate dismissal).
- `ios/App/App/LLTTimerActivityAttributes.swift` — shared model; must
  be a member of BOTH targets (App membership is wired in the project
  file; the extension membership is one checkbox in the steps below).
- `ios/App/App/BridgeViewController.swift` + storyboard class change.
- `ios/App/App/Info.plist` — `NSSupportsLiveActivities` = YES.
- `ios/LLTTimerWidget/` — the extension sources (lock screen + Dynamic
  Island; system-rendered countdown over a closed interval, so it
  clamps at zero).
- Unit tests: 6 new Live Activity tests; timer file 23/23, including
  the deferred-promise ordering test and Step 1 regression assertions.

## Background expiration — the honest behavior (amendment 1)

With the app suspended at expiry: the system-rendered countdown reaches
zero and stops (closed interval), `staleDate` marks the activity stale,
and the Step 1 notification fires with the 11-second chime as always.
**iOS does not remove the activity by itself** — no API does that
without a push. The stale activity (showing 0:00) is removed when the
app next launches or returns to the foreground and reconcile calls
`end`. Verify this on device (matrix below); if zero-dwell removal is
ever required, it needs push infrastructure, which is out of scope and
would need separate approval.

## Xcode steps (Chief — the extension target is created by Xcode so the
project file entries are machine-generated, not hand-written)

In the native worktree, on this branch:

1. `git fetch origin && git reset --hard origin/spike/phase3-live-activities`
2. `rm -rf dist-pages`, rebuild with the usual stamps (throwaway values
   are fine for the spike), `npx cap sync ios`.
3. Open `ios/App/App.xcodeproj`. File → New → Target → **Widget
   Extension**: Product Name **LLTTimerWidget**, uncheck "Include
   Configuration App Intent", Finish; activate the scheme when asked.
4. Delete the generated `LLTTimerWidget.swift` / `Info.plist` /
   Assets the wizard made inside the `LLTTimerWidget` group and move
   them to Trash — the repo's `ios/LLTTimerWidget/` files replace them:
   drag `LLTTimerWidget.swift` and `Info.plist` from Finder into the
   group (target membership: LLTTimerWidget only).
5. Select `ios/App/App/LLTTimerActivityAttributes.swift` in the App
   group and, in the File inspector's Target Membership, ALSO check
   **LLTTimerWidget**.
6. Signing: select the App target and the LLTTimerWidget target in turn
   — Personal Team, Automatically manage signing, for both. (This is
   the provisioning check: a second target signing under free
   provisioning.)
7. Run on the physical iPhone.

If Xcode reports Swift compile errors, send Muse the exact error text
— the Swift in this spike has not been compiled anywhere yet.

## Device validation matrix (amendment 7)

Use a 1-minute timer setting; isolated test data only.

1. Pre-meal: start → activity appears on lock screen with a live
   countdown; Dynamic Island compact view counts down too.
2. Low-glucose recheck: start → activity shows "Recheck Glucose".
3. Adjust +1 min → countdown target moves.
4. Stop early → activity disappears immediately; no notification at the
   original expiry (Step 1 behavior unchanged).
5. Suspended expiry: start a 1-minute timer, lock, leave the app
   suspended → chime fires at expiry; activity shows 0:00 / stale; open
   the app → activity is removed by reconcile.
6. Manual dismissal: swipe the activity away mid-timer → the in-app
   timer keeps running and the notification still fires at expiry.
7. Disabled Live Activities (Settings → Lando's World → Live Activities
   off): timer + notification work exactly as before; no activity.
8. Relaunch cleanup: force-quit mid-timer, relaunch → the running
   timer's activity is re-adopted (same countdown), not duplicated.
9. Rapid transitions: start → stop → start quickly → exactly one
   activity, for the latest timer.

Report back: which items pass/fail, any signing or embedding errors,
and the exact text of any Xcode build errors.
