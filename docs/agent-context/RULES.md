# Kaasu rules

Project rules for every agent working here. They add to the machine-wide `AGENTS.md`, and don't repeat it. Set on 2026-11-07. Limits marked "proposed" are starting values that the user can change.

## The phone holds real data

Kaasu is the user's own budget tracker, so treat their phone like production.

**Never run these on the phone:**

- The old `scripts/e2e-device.mjs`, deleted on 2026-11-07. It ran `pm clear app.kaasu`, tried to delete **all SMS** with `content delete --uri content://sms`, and turned Wi-Fi and mobile data off and on, with no check for which device it was on. Don't restore it from git history.
- `adb uninstall app.kaasu` or `pm clear app.kaasu`. Either one erases Kaasu's data, and cloud backup is off.
- `content query` or `content delete` on SMS. Never dump the inbox, even to debug.
- `svc`, `settings put`, or anything else that changes phone settings.

**Rules for the phone:**

- Ask before any `adb` command that targets the phone, and before installing.
- Install only with `adb install -r` and a release-signed APK. The signature must match, because a debug APK can't update a release install.
- If an install fails on signature or version, stop and ask. Never uninstall to get past it.
- Before installing a release that migrates data, make sure the user has a fresh backup.
- Set `ANDROID_SERIAL` when more than one device is attached.

## No emulator

The user's decision: this machine can't handle it.

- Don't start an emulator or AVD, or create one.
- Don't download system images.
- Don't use a plan or done-claim that needs an emulator.

The old device test needed `adb emu` to send SMS, so it went with the emulator. To reuse its list of checks for a phone checklist, read it with `git show 59afa24:scripts/e2e-device.mjs`.

## How to test, lightest first

Stop at the lightest level that proves the change.

| Level | Use for | Command |
|---|---|---|
| 1. Types and unit tests | All logic: parser, ledger, migrations, backups | `pnpm typecheck && pnpm test` |
| 2. Browser | Screens and flows. `src/native/smsInbox.web.ts` supplies sample SMS | `pnpm dev` |
| 3. JVM unit tests | Native logic that doesn't need Android, such as sender matching | `cd android && ./gradlew testDebugUnitTest` |
| 4. Build only | Native or config changes compile | `pnpm apk` |
| 5. Phone, by the user | Real SMS, permissions, notifications, receivers, reminders | A written checklist |

- Keep logic in `src/domain` as pure functions, so level 1 can test it.
- Keep native code thin, and move decisions into plain methods that level 3 can test. No JVM tests exist yet beyond the template.
- Add new SMS formats to the parser tests before changing the parser.
- For level 5, give the user short numbered steps with expected results, and record what they report.
- Never say a native behaviour works until it has passed on the phone. Otherwise, list it in `KNOWN-GAPS.md`.

## Keep the machine light

- Build an APK only for native changes or when the user will install it. Web-only changes stop at level 2.
- Run one Gradle build at a time, including across subagents.
- After Gradle work, run `cd android && ./gradlew --stop`.
- Stop dev servers and close browsers when finished. Leave nothing running in the background.
- Run focused tests while iterating, and the full suite before a done-claim.

Baseline on 2026-11-07: `node_modules` 264 MB, `android/app/build` 102 MB, `~/.gradle` 2.9 GB.

## Keep the app light

Baseline on 2026-11-07: release APK 12 MB, `dist` 624 KB.

- Report APK size in each release's notes.
- Proposed: stop and ask if one change adds over 1 MB to the APK.
- Ask before adding any dependency, npm or Android. Check the installed ones first, including platform features.
- Don't add a bundled AI model without a decision from the user. Ask Kaasu is rule-based for now.
- Don't add new permissions without a decision recorded in `V2-PLAN.md`.

## Data and privacy

- The APK never has `INTERNET`. No accounts, cloud, analytics or crash reporting.
- **The GitHub repo is public.** Real SMS, account digits, names, UPI IDs and amounts never go into commits, fixtures, issues, logs or docs. Mask every sample, and invent the values when masking would still identify someone.
- Don't store skipped messages. Activity logs hold counts only.
- Excluded senders' text must never reach JavaScript once E12 part 1 ships.
- The keystore in `~/.kaasu/` must never be committed, printed or moved. Losing it blocks app updates.
- Treat SMS and imported files as hostile input, with length limits and no patterns that can hang.

## Code and data model

- Money is integer paise.
- Every stored-data change needs a migration that preserves existing data and a test using a V1 fixture.
- Backups must keep opening older versions.
- Only JavaScript writes to SQLite. Native code queues its input, and JS applies it through `src/domain`.
- The parser stays in JS. Native code filters only by sender and date, plus an optional display-only amount in notifications.
- New analysis features only read the ledger, and keep their own records separately.

## Process

- No V2 production code until the user approves the implementation plan for that release. `ISSUES-STACK-PLAN.md` was approved on 2026-11-07.
- Finish one release and use it on the phone for about a week before starting the next. The approved stack is the one exception.
- Features are tracked in `V2-PLAN.md`, and extras in GitHub issues #1 to #9.
- Before writing to GitHub, check `gh auth status`, because the active account may not be the one intended. Ask before pushing or changing repo settings.
- Keep `STATUS.md`, `KNOWN-GAPS.md` and `V2-PLAN.md` current.
