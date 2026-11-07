# Known gaps

## Not verified

- **Real phone.** Agent testing used an Android 15 `google_apis` emulator. The user has run a partial test on their phone and reported no breakage so far. OEM battery savers and the other points below remain unconfirmed.
- **Restricted settings flow.** The test installed via `adb`, which does not trigger Android's sideload block. The user reports the block appeared on their phone and they overrode it in Settings. Whether Kaasu's on-screen steps were followed or accurate is unconfirmed.
- **Release WebView debugging.** `MainActivity` turns it off for non-debuggable builds, but the emulator still exposed a devtools socket on the release APK. Probably emulator-image behavior. Check on a retail phone.
- **Kaasu's own reminders firing at their planned time.** A test notification through the same plugin call was delivered in 45 seconds. Scheduled alarms were confirmed in `dumpsys alarm`, but were not observed firing, and reboot restore was not exercised.
- **Tapping a notification** to open the right screen, especially from a cold start.
- **Completing a share** to Drive, Files or email. Only opening and cancelling the share sheet was tested.

- **No automated device test.** The emulator and `scripts/e2e-device.mjs` are gone. Native behaviour now relies on JVM unit tests and the user's phone checklist.

- **Stamping and migrating on real SQLite.** `loadState` is tested with `MemoryDb` and was run in the browser with `localDb`. The `sqliteDb` path, including whether `executeSet` rolls back on failure, has not run on the phone since this change. The fatal screen says "Nothing was changed", which relies on that rollback. Evidence: `src/store/migrations.test.ts`.
- **No real migration has shipped.** `MIGRATIONS` is empty, so the schema is 1 and the runner has only run with migrations supplied by tests. The first real one should be checked on the phone with a fresh backup in hand.

## Reported by the user

- **No control over SMS reading.** Granting permission immediately reads every inbox message from the last 30 days, from all senders, with no preview. Non-payment messages are parsed and dropped, but reach JavaScript memory first. The user confirmed the 30-day range on their phone and said the number of items felt like too many. Planned fix: E12 part 1 in `V2-PLAN.md`.

## Accepted limits

- Reminders are inexact, so they may arrive up to about an hour after 9am. Exact alarms would send the user to a system settings page.
- SMS is read on app open and every 30 seconds while the app is visible. Nothing runs in the background, so payments are only asked about after opening the app.
- Messages from phone numbers of 10+ digits are ignored as personal. A bank sending from such a number would be missed.
- SMS older than 3 days that first arrives after the last scan is missed. First scan and a restore-by-replace look back 30 days.
- The on-device database is not encrypted, and there is no app lock. It relies on Android's app sandbox, with cloud backup turned off.
- CSV exports stay in the app's private cache until the next app start.
- ₹ uses the phone's system font, because the bundled font subsets do not include it.
- Android 8 and later get the new icon. Android 7 shows the default Capacitor icon.

- Loading checks a stored row's shape only: valid JSON, an object, and an `id` matching the row. It doesn't apply the backup validators, because a V1 row they would reject would lock the user out of their data. So a row with wrong field types still loads as it did before, while a backup holding the same row is rejected.
- A damaged stored row stops the app on the fatal screen, with no way to skip that row. This protects the data from being overwritten, but recovery needs a developer.
- Backups exclude settings, as they did in V1. They describe the phone, and restoring them could turn SMS reading back on without consent.

## Keys

The release keystore and its password are in `~/.kaasu/`, outside the repo. Losing them means future updates cannot install over the app without uninstalling it, which erases its data unless a backup is restored.
