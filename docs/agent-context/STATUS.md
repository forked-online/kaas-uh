# Status

**Now:** Milestones 1-6 of `PLAN.md` merged to local `main`, not pushed. V2 planning continues on `feature/v2-control-center`. Tested on an Android 15 emulator, not yet on a real phone.
**Next:** a new session goes through `V2-QUESTIONS.md` with the user. V2 production code waits for approval. Resume steps: `README.md`.

- V1 prototype: `prototype/kaasu-prototype.html`, https://app.superset.sh/page/kaasu-budget-tracker-prototype-7j2wow
- V2 overview: `prototype/kaasu-v2-overview.html`, https://app.superset.sh/page/kaasu-v2-plan-q2gckz
- V2 prototype: `prototype/kaasu-v2-prototype.html`, https://app.superset.sh/page/kaasu-v2-prototype-zy2cwl

## Product behavior being tested

- On open, scan new SMS and queue each unlogged debit or credit for the user to explain.
- Skip OTPs, failed payments, bills and promos. Remove duplicates by UPI reference.
- Debts have an "ask on" reminder date, with no due date. The user picks the next date after asking.
- Money lent or repaid is excluded from spending and income.

## Open decisions

All in `V2-QUESTIONS.md`, including the backup schedule.

## Decisions

- Export and import (user, 2026-11-07): password-protected full backup (PBKDF2-SHA256, AES-GCM), plain CSV export that cannot be imported. Import previews first, then merges or replaces after confirmation.
- Record IDs are UUIDs. Merge keeps the phone's version on conflict.
- Export uses the Android share sheet. Import uses the WebView file input and Android's file picker.

- Stack (user, 2026-11-07): React + Capacitor, built into an APK for personal use.
- SMS access: small custom Android plugin (READ_SMS only) rather than a low-usage community plugin. Scan the inbox on app open.
- Distribution: direct APK install, not Google Play. Play generally requires apps to be the default SMS handler to request READ_SMS.
- Android 15 and later block SMS permission for sideloaded apps until the user allows restricted settings. Build this step into onboarding.
- Reminders: `@capacitor/local-notifications`. Needs notification permission on Android 13+.
- Visual direction: dark aubergine and brass. Hatched means not yet accounted for, solid means settled.
- Reminders are inexact (`isExactNotification: false`), because exact mode opens a system settings page.
- Storage: `@capacitor-community/sqlite`, one `records` table of JSON rows, written as atomic diffs.
- Parser: user tested with their own bank SMS and reported it works.


## Ledger

- 2026-11-07: First prototype built and published. Core flows driven in a browser with no page errors.
- 2026-11-07: Full app built. Sonnet subagents reviewed Epic 2, Epics 3-5, and Epic 6 with the fixes. `scripts/e2e-device.mjs` drives the APK on an emulator.
- 2026-11-07: V1 merged to local `main`. V2 epics and prototypes drafted, with Events and Friends added at the user's request.
- 2026-11-07: User reported V1 reads SMS immediately after permission is granted, during their phone test. Code confirms an automatic 30-day scan of all senders. Added E12 Control Center, the brainstorm and the question list. Rest of the user's phone test results not yet received.
