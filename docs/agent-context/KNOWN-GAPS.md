# Known gaps

## Not verified

- **Bills from SMS (#1).** All bill wording fixtures are invented; no masked real samples have been checked. Schema 5 migration on real SQLite, reminders firing and clearing, notification routing, payment suggestions on Android, and Sonnet re-review of the fixes remain unverified. Back up before phone testing; #1 remains open.
- **Bill limits and interpretation.** At 500 open bills, new statements are not kept; the Bills screen warns when full, but messages outside the scan overlap may need a later rescan after space is freed. Up to 1000 records are retained, dropping oldest paid or dismissed records first; once removed, a historical rescan can recreate one. Sender answers are capped at 500 each, are not backed up, and have no reset control. Payment matching is a suggestion, not proof; only one candidate can be selected during review. Missing or invalid due dates have no reminder; yearless dates use the received year unless over 60 days earlier, then the next year, with yearless leap days advanced to the next valid year. Reminders stop after seven overdue days; the existing limit of 50 and inexact 9am scheduling apply. Counts-only scan history does not separately count bills.
- **Payee pages phone and review (#4).** The entry, merge, reversal and rule controls were exercised with invented data in an isolated browser; schema 4 migration on real SQLite and Android UI remain unverified. Sonnet requested changes and the fixes need re-review. Back up before phone testing.
- **Payee backup bounds (#4).** Alias storage permits at most 500 links and 500 characters per name; backups whose combined entry amounts exceed JavaScript's safe integer limit are rejected even if no individual payee would overflow. A legacy local history whose payee totals overflow shows an error instead of inaccurate amounts.
- **Cash wallet phone.** The coordinator reports Sonnet exercised the cash browser flow; this worker did not independently witness it. Schema 3 migration on real SQLite and the Android UI remain unverified; make a fresh backup before phone testing.
- **ATM formats.** Cash withdrawal recognition uses invented examples only; masked real ATM formats have not been supplied or verified. Withdrawal suggestions are heuristic and require confirmation.
- **Quick add (#5).** The grammar accepts one amount (`+` for money in), at most one date from `today`, `yesterday` or `YYYY-MM-DD`, and the rest as payee. It does not read rupee prefixes, weekday or `DD/MM` dates, cash-tagged spending, or category guesses from names; without a saved rule the screen asks. Verified with invented phrases, unit tests and the web browser only; Android use and Sonnet review remain pending. Evidence: `src/domain/quickAdd.ts`, `src/ui/moneyScreens.tsx`.
- **Calendar view (#6).** Unit tests and an invented browser run only; the Android WebView, the real SQLite path and review are unverified. It uses calendar months because the month start day setting from #6's dependency does not exist yet, so #6 stays open. Evidence: `src/domain/calendar.ts`, `src/ui/trackScreens.tsx`.
- **Real phone.** Agent testing used an Android 15 `google_apis` emulator. The user has run a partial test on their phone and reported no breakage so far. OEM battery savers and the other points below remain unconfirmed.
- **Restricted settings flow.** The test installed via `adb`, which does not trigger Android's sideload block. The user reports the block appeared on their phone and they overrode it in Settings. Whether Kaasu's on-screen steps were followed or accurate is unconfirmed.
- **Release WebView debugging.** `MainActivity` turns it off for non-debuggable builds, but the emulator still exposed a devtools socket on the release APK. Probably emulator-image behavior. Check on a retail phone.
- **Kaasu's own reminders firing at their planned time.** A test notification through the same plugin call was delivered in 45 seconds. Scheduled alarms were confirmed in `dumpsys alarm`, but were not observed firing, and reboot restore was not exercised.
- **Tapping a notification** to open the right screen, especially from a cold start.
- **Completing a share** to Drive, Files or email. Only opening and cancelling the share sheet was tested.

- **No automated device test.** The emulator and `scripts/e2e-device.mjs` are gone. Native behaviour now relies on JVM unit tests and the user's phone checklist.

- **Stamping and migrating on real SQLite.** `loadState` is tested with `MemoryDb` and was run in the browser with `localDb`. The `sqliteDb` path, including whether `executeSet` rolls back on failure, has not run on the phone since this change. The fatal screen says "Nothing was changed", which relies on that rollback. Evidence: `src/store/migrations.test.ts`.
- **Refund schema migration on phone.** Schema 2 adds refund links; the V1-to-V2 step fills links with null. Tested in memory, not on real SQLite. Make a fresh backup before testing on the phone.
- **Refund flow on phone.** Manual linking was exercised in the browser; SMS review, restore, and Android UI remain unverified on a phone. No unlink control exists yet: deleting the refund or purchase removes the link. An unlinked refund counts as income until linked. A merge can leave a conflicting imported refund unlinked and counts that as a conflict.
- **Refund suggestion limit.** Only the five highest-ranked eligible purchases are offered, with no search or show-more control; older or differently named purchases outside those five cannot currently be linked. Evidence: `refundCandidates` and `TxnScreen`.

- **E12 part 1 on the phone (PR 2).** Unit tests, JVM tests and the browser stand-in pass, and the debug APK builds, but `SmsInboxPlugin` has never run against a real inbox. Unverified until the checklist in the PR body passes: `listSenders` and the two-step `read` against the real provider, including the `_id IN (...)` body query on the user's phone; that excluded text stays out of JavaScript; and the V1 upgrade on the user's real data.
- **Sender header formats.** The core-name rule (drop a 2-character prefix and a 1-character suffix) comes from remembered examples, not real SMS. A bank whose header differs on some messages would appear as two senders. A bank sending as one name without a hyphen, such as `VMHDFCBK`, wouldn't match `HDFCBK`. The list of likely bank names is from memory too, and only affects which unticked group a sender appears in. Evidence: `android/app/src/test/resources/sender-cases.tsv`, `src/domain/senders.ts`.
- **User-facing permission claim.** The copy says Android's SMS permission can't be limited by sender. Basis: the permission model as understood, not re-checked in current Android docs.

## Reported by the user

Nothing open. The "no control over SMS reading" report is fixed in code by PR 2, `feature/sms-consent`. Confirmation on the phone is pending, see below.

## Accepted limits

- **Cash wallet scope (#3).** Bank balances and E4 account integration do not exist yet; cash is derived from tagged ledger entries. Quick add logs ordinary entries only, so cash spending still uses the full form. The 30-day cash prompt appears on Home only, based on the most recent dated cash entry; it is not a scheduled notification. Cash refunds cannot be linked to purchases yet. Issue #3 remains open.
- **Calendar streaks.** Streaks are counted within the displayed calendar month: a run that crosses a month boundary is split. Tracking is assumed to start on the earliest day Kaasu holds evidence for: the SMS start point, or the earliest entry, message or bill. Deleting all the early entries and messages moves that date forward, so older days then read as "before tracking began". Hatched days cover pending money out that is not a cash withdrawal, the same rule as Home's unlogged total. A linked refund nets against the purchase's day, so a fully refunded day shows as no-spend while its entries stay in the day panel.
- Reminders are inexact, so they may arrive up to about an hour after 9am. Exact alarms would send the user to a system settings page.
- SMS from approved senders is read on app open and every 30 seconds while the app is visible, once a start point and senders are chosen. Nothing runs in the background, so payments are only asked about after opening the app.
- Sender limits are Kaasu's own. A spoofed message using an approved core name is read like a real one, and any prefix matches.
- Declined and new sender names are stored in settings, so each is asked about once. Names only, and never in backups. Every new sender asks, including promotional ones, through one line on Home. Past 500 declined names the oldest answers go, so those senders are asked again.
- Sender lists stop at 500 new names, newest first. Approved, declined and waiting names don't use up that room. A cut-off list shows a notice and a name search, on the sender screen and on Home after a scan, so a bank can be hidden but not silently. Finding it means knowing part of its name. Evidence: `SenderRules.Tally`, `noteSenders`.
- With "from now on", nothing earlier than the start point is read. After a pause, "Resume from now" never reads what arrived during it from senders already approved. A sender approved later offers its history back to the original start point, including that period, in its own preview.
- Deleted messages (`src/domain/intake.ts`, a `ponytail:` shortcut): native ids of up to 5000 deleted messages are kept so rescans can't re-add them. Past that, choosing a very old start date again could re-read the oldest. Once a message is deleted, its reference no longer catches a second SMS about the same payment, and merging an older backup brings its text back.
- An entry keeps `messageId` after its message is deleted. It holds no text. Deleting such an entry removes it for good, with nothing to send back to review.
- Ignoring messages through triage has no undo in the UI. `restoreMessage` exists but has no screen. They stay stored and can be deleted.
- Above 5 waiting payments, the review queue doesn't open by itself, and Home offers triage. The threshold is a proposed value (`LONG_QUEUE`).
- Messages from phone numbers of 10+ digits are ignored as personal. A bank sending from such a number would be missed.
- SMS older than 3 days that first arrives after the last scan is missed. A restore-by-replace looks back 30 days, but never before the chosen start point, and reads nothing without consent. A first scan reads from the chosen start point.
- The on-device database is not encrypted, and there is no app lock. It relies on Android's app sandbox, with cloud backup turned off.
- CSV exports stay in the app's private cache until the next app start.
- ₹ uses the phone's system font, because the bundled font subsets do not include it.
- Android 8 and later get the new icon. Android 7 shows the default Capacitor icon.

- Loading checks a stored row's shape only: valid JSON, an object, and an `id` matching the row. It doesn't apply the backup validators, because a V1 row they would reject would lock the user out of their data. So a row with wrong field types still loads as it did before, while a backup holding the same row is rejected.
- A damaged stored row stops the app on the fatal screen, with no way to skip that row. This protects the data from being overwritten, but recovery needs a developer.
- Backups exclude settings, as they did in V1. They describe the phone, and restoring them could turn SMS reading back on without consent.

## Keys

The release keystore and its password are in `~/.kaasu/`, outside the repo. Losing them means future updates cannot install over the app without uninstalling it, which erases its data unless a backup is restored.
