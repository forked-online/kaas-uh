# Status

**Now:** The original V2 stack (#10 to #19) is merged. PRs #20–#23 are open and stacked; #23 contains PR3–PR6. Typecheck, 845 tests, browser checks with invented data, and the 1.2.0 release build pass. This feature work has not run on a real phone.
**Next:** review/merge the PR stack, then the user can install the APK after exporting a fresh backup. Do not install it: phone targeting and installation require the user's approval. Resume steps: `README.md`.

- V1 prototype: `prototype/kaasu-prototype.html`, https://app.superset.sh/page/kaasu-budget-tracker-prototype-7j2wow
- V2 overview: `prototype/kaasu-v2-overview.html`, https://app.superset.sh/page/kaasu-v2-plan-q2gckz
- V2 prototype: `prototype/kaasu-v2-prototype.html`, https://app.superset.sh/page/kaasu-v2-prototype-zy2cwl

## Stack release 1.1.0

Built on 2026-11-07 from `feature/subscription-watch`, the top of the stack: 25 test files, 652 tests passed, `pnpm typecheck` clean.

- APK: `kaasu-1.1.0.apk` in the repo root, ignored by git. 12,408,949 bytes. SHA-256 `d37df3b33f1a1313fb0ab59a6eea91fd26bf70b6ca0988b7ee43128f32a9df29`.
- Package `app.kaasu`, versionCode 2, version 1.1.0. Signed with the same certificate as `kaasu-1.0.0.apk`, confirmed with `apksigner`. `INTERNET` isn't among its permissions, confirmed with `aapt2`.
- Keep `kaasu-1.0.0.apk` and a backup made by 1.0.0. Android won't install 1.0.0 over 1.1.0 without erasing data, and 1.0.0 can't open the newer backups.

## Events and Groups release 1.2.0

Built on 2026-11-10 from `feature/shared-expenses` at versionCode 3 / 1.2.0. APK: `kaasu-1.2.0.apk` in the repo root, ignored by git; 12,425,845 bytes. SHA-256 `d91f6740913cd6a894dbc72c757e007a3b9d822a878b20ed83291eaac7ad68ae`. `apksigner` confirms the same certificate as 1.1.0. `aapt2` confirms there is no `INTERNET` permission. Increase from 1.1.0: 16,896 bytes.

The feature adds schema 9 shared expenses and schema 10 settlements after schema 7 People and schema 8 Groups/Events. User share entries alone count as spending; settlements do not count as income or spending.

Verified in browser with invented data: create a group, event, and equal split; group summary shows whole bill and personal share; record a settlement and see the balance clear; SMS review's “Share it” logs only the user's half to the ledger. The browser SMS fixture was removed after the check.

Phone checklist for 1.2.0:
1. Export a fresh backup from the installed version and keep it off the phone.
2. Install only with `adb install -r kaasu-1.2.0.apk` after the user explicitly approves phone access. Never uninstall to resolve a failure.
3. Confirm existing data remains intact; the schema migration reports changes and a saved pre-upgrade copy is available in Settings.
4. Add a saved person, group, event, shared expense, and settlement. Confirm only your share appears in spending, and balances match the split.
5. Review an outgoing SMS using “Share it”; review an incoming repayment suggestion if one appears. Confirm both require your tap and ordinary income/spending totals exclude settlements.
6. Export a backup and reopen it in Import to confirm shared expenses and settlements are included.

Do not use real SMS, account details, or names in public fixtures or reports. Real SQLite migration, Android rendering, SMS settlement matching, and phone upgrade from 1.1.0 remain unverified.

| PR | Work | Issue | Review |
|---|---|---|---|
| #10 | Docs and rules | | None needed, docs only |
| #11 | Storage migrations | | Sonnet |
| #12 | SMS consent | E12 part 1 | Sonnet, twice |
| #13 | Refund matching | Closes #2 | Sonnet. Its last small fixes were read by the orchestrator |
| #14 | Cash wallet | Part of #3 | Sonnet, twice. The final rule was specified and read by the orchestrator |
| #15 | Payee pages | Closes #4 | Sonnet. Its fixes were read by the orchestrator |
| #16 | Bills from SMS | Part of #1 | Sonnet, then the orchestrator's old-versus-new parser comparison |
| #17 | Quick add | Closes #5 | Orchestrator only |
| #18 | Calendar | Part of #6 | Orchestrator only |
| #19 | Subscription watch | Closes #7 | Orchestrator only |

Skipped for now: #8 salary-day plan and #9 receipts and warranties. Implementation moved from Claude to GPT-6.1 Terra to DeepSeek V4.1 Flash as limits and the user's choices changed. Commit trailers show which.

### Unverified

- Nothing has run on a real phone or on real SQLite, including the upgrade from 1.0.0 to schema 6.
- Every SMS format is invented. Bills and ATM detection are the most likely to need tuning. Sender header formats and the likely-bank list are also unverified.
- `SmsInboxPlugin` content queries have only compile and JVM rule coverage. The SMS-permission wording on screen wasn't re-checked in Android docs.
- One SMS scan test depends on the time of day on PRs #12 to #15 alone. #16 fixes it.

### Phone checklist

Full per-feature steps are in each PR description. Stop and report at any failure, and never uninstall to get past one.

1. Make a backup in 1.0.0 and keep the file off the phone. Expected: backup saved.
2. `adb install -r kaasu-1.1.0.apk`. Expected: it installs over 1.0.0 without losing data.
3. Open Kaasu. Expected: all data intact, with no "could not open your data" screen, and "Where should Kaasu start?" with nothing new queued.
4. Tap "Not now". Expected: Home with everything intact and a prompt.
5. In the import screen, open the backup from step 1 and check the counts without merging or replacing. Expected: it opens, with the right counts.
6. Choose a date and tick your banks only. Expected: no personal numbers in the list, and a preview by sender. Confirm. Expected: the number added equals the preview total.
7. Make a UPI payment with the app open and wait 30 seconds. Expected: it is queued, and the log shows counts only.
8. Receive an OTP and a message from an unticked sender. Expected: neither appears anywhere in Kaasu.
9. Pause, make a payment, then resume and catch up. Expected: nothing queued while paused, and queued after catching up.
10. Link a refund to a purchase. Expected: spending drops by the refund, and it isn't income.
11. Withdraw from an ATM. Expected: "Move to cash" is suggested, or can be chosen by hand, and spending doesn't change. Add cash spending. Expected: cash falls and spending rises.
12. Tap a payee on an entry. Expected: history and totals are right. Merge two names, then undo. Expected: totals combine, then return.
13. When a real bill SMS arrives, confirm the sender. Expected: it appears under Bills, separate from spending, with reminders 3 days before and on the due date. Note any bill misread, or any payment shown as a bill.
14. Type `tea 20` in Quick add, then `tea 20 30`. Expected: the first previews and saves after you choose a category, and the second is refused.
15. Open Insights, then Day by day. Expected: the month total equals Home's Spent, and unlogged days are hatched.
16. Open Subs. Expected: late payments and recent price changes are flagged, and nothing is added without your tap.
17. Make a new backup and open it. Expected: it opens, with the right counts.

## Product behavior being tested

- On open, scan new SMS and queue each unlogged debit or credit for the user to explain.
- Skip OTPs, failed payments and promos. Candidate bills are separate from payments and require sender confirmation. Remove duplicate payments by UPI reference.
- Debts have an "ask on" reminder date, with no due date. The user picks the next date after asking.
- Money lent or repaid is excluded from spending and income.

## Open decisions

All in `V2-QUESTIONS.md`, including the backup schedule.

## Decisions

- Export and import (user, 2026-11-07): password-protected full backup (PBKDF2-SHA256, AES-GCM), plain CSV export that cannot be imported. Import previews first, then merges or replaces after confirmation.
- Record IDs are UUIDs. Merge keeps the phone's version on conflict.
- Export uses the Android share sheet. Import uses the WebView file input and Android's file picker.

- Audience (user, 2026-11-07): for now, an experimental project only for the user, with many advanced features.
- No emulator (user, 2026-11-07): this machine can't handle it. Testing and machine rules are in `RULES.md`.
- Stack (user, 2026-11-07): React + Capacitor, built into an APK.
- SMS access: small custom Android plugin (READ_SMS only) rather than a low-usage community plugin. Scan the inbox on app open.
- Distribution: direct APK install, not Google Play. Play generally requires apps to be the default SMS handler to request READ_SMS.
- Android 15 and later block SMS permission for sideloaded apps until the user allows restricted settings. Build this step into onboarding.
- Reminders: `@capacitor/local-notifications`. Needs notification permission on Android 13+.
- Visual direction: dark aubergine and brass. Hatched means not yet accounted for, solid means settled.
- Reminders are inexact (`isExactNotification: false`), because exact mode opens a system settings page.
- Storage: `@capacitor-community/sqlite`, one `records` table of JSON rows, written as atomic diffs.
- Parser: user tested with their own bank SMS and reported it works.


## Ledger

- 2026-11-07: PR 6 Sonnet review requested changes; regression tests and fixes narrow payment/promo classification, choose total amount and actual due dates, resolve yearless leap days, bound payment suggestions by date, and stop overdue bill reminders after seven days. Typecheck and 531 tests pass; an invented bill's amount and date were checked in the browser. Re-review and phone verification remain pending.
- 2026-11-07: PR 6 bills implemented locally: schema 5, backup and V1 migration, invented SMS parsing, sender confirmation, separate bills, payment suggestions and reminders. Typecheck and 497 tests pass; browser exercised consent preview, confirmation and mark-paid using an invented message. Real bill formats, Android reminders/SQLite and Sonnet review remain unverified; #1 stays open.
- 2026-11-07: PR 5 payee pages work in progress: schema 4 aliases, history and rule shortcut implemented with invented tests; typecheck and 461 tests passed. Entry detail to payee page was exercised in the browser, but merge/unmerge and rule UI, phone, SQLite migration and Sonnet review remain unverified. The page only opens via entry detail, cannot merge two existing alias groups, and lifetime sums need safe-integer overflow handling; issue #4 remains open.
- 2026-11-07: First prototype built and published. Core flows driven in a browser with no page errors.
- 2026-11-07: Full app built. Sonnet subagents reviewed Epic 2, Epics 3-5, and Epic 6 with the fixes. `scripts/e2e-device.mjs` drives the APK on an emulator.
- 2026-11-07: V1 merged to local `main`. V2 epics and prototypes drafted, with Events and Friends added at the user's request.
- 2026-11-07: User reported V1 reads SMS immediately after permission is granted, during their phone test. Code confirms an automatic 30-day scan of all senders. Added E12 Control Center, the brainstorm and the question list. Rest of the user's phone test results not yet received.
- 2026-11-07: User answered A1-A4 and B1. 30-day scan confirmed on their phone, no breakage reported so far, restricted settings block overridden. Per-bank-account tracking added to scope. The user then changed B1 from friends, family and FOSS to a project only for them for now. Wrote `research/v2-recommended-approach.md` as a one-user proposal, not yet approved.
- 2026-11-07: User approved the approach, said they like most earlier features and want more. Restored the first draft's cuts in later releases, recorded answers, revised the release order in `V2-PLAN.md`, and listed extra feature candidates (K1).
- 2026-11-07: User chose candidates 1 to 9. Created GitHub issues #1 to #9 on the public `forked-online/kaas-uh`, without labels because the active `gh` account, `vixyz-work`, has READ permission. The issues are authored by that account, not `mrvigneshvt`. The issues cite code that is only on local branches.
- 2026-11-07: Added `RULES.md` at the user's request. Retired the emulator and `scripts/e2e-device.mjs`. Found that the script would wipe app data and try to delete all SMS on any attached device. With the user's approval, deleted the script and AVD `kaasu35`, and added a root `AGENTS.md` pointing to the rules.
- 2026-11-07: User asked for issues #1 to #9 as stacked PRs with Sonnet review. Wrote `ISSUES-STACK-PLAN.md`. User approved it, chose a private repo, accepted reduced scope and invented fixtures, and added E12 part 1.
- 2026-11-07: PR 1 `feature/storage-migrations` built locally: one collection definition in `src/domain/schema.ts`, stored schema version with a migration runner (`MIGRATIONS` is still empty, so the current schema is 1), and backup v2 that opens v1. `pnpm typecheck` and `pnpm test` pass, and V1 load plus the newer-data fatal screen were checked in the browser. Not run on the phone. Sonnet review pending.
- 2026-11-07: Sonnet review of PR 1 approved, with one minor finding fixed: a failed version-stamp write no longer locks the user out at schema 1.
- 2026-11-07: PR 2 `feature/sms-consent` built locally (E12 part 1): nothing read before a start point and approved senders, native sender filtering with a rule shared with JS by test cases, dry-run preview through `ingestInbox`, new senders asked once by name, triage, counts-only log, pause, deleting stored messages. A V1 install keeps its data and goes to setup, with nothing read. Decisions: settings stay out of backups, overriding the line in E12's Build; off withdraws the start point while pause keeps it; a deleted message's entries keep `messageId`; native ids of deleted messages are kept so rescans can't re-add them. `pnpm typecheck`, `pnpm test`, `testDebugUnitTest` and `pnpm apk` pass, and both fresh and V1 flows ran in the browser. Not run on the phone. Sonnet review pending.
- 2026-11-07: Sonnet review of PR 2: changes needed, one major and three minor or nit findings, all fixed. A cut-off sender list now shows a notice with a name search, listed newest first, and answered names don't use up the 500 slots. Paging follows native's `more`. "Resume from now" keeps the original start point in `smsStartMs` and adds `smsSkipBeforeMs`. A preview overtaken by a scan is shown again before saving. Fixes not re-reviewed by an agent. Not run on the phone.
- 2026-11-07: PR 2 re-review confirmed F1–F4 and found N1: the declined cap dropped just-declined higher-ranked names. Fixed by retaining new declines ahead of older ones, and highest-ranked new declines when they alone exceed the cap; two real-choice regression tests failed before the fix and pass after it. `pnpm typecheck` and `pnpm test` pass (386 tests). Not run on a phone.
- 2026-11-07: PR 3 refund matching implemented locally: user-confirmed links net against the purchase month and category; unlinked refunds remain income, and deleting a purchase unlinks its refunds. Schema 2 migration and backups covered by tests; manual browser flow exercised. Phone and Sonnet review pending.
- 2026-11-07: PR 3 Sonnet review approved with two minors; debt deletion now unlinks surviving refunds and suggestions show only the five best candidates. Both regressions reproduced before the fix; `pnpm typecheck` and `pnpm test` pass (395 tests). Fixes not re-reviewed by Sonnet.
- 2026-11-07: PR 4 cash wallet implemented locally as cash-tagged ledger entries with schema 3 migration and encrypted backup coverage; withdrawals are excluded from spending, manual cash spending and labelled adjustments are supported. Browser verification blocked by an already-in-use Playwright profile; phone and Sonnet review pending. Bank accounts, quick add, and real ATM format verification remain open in #3.
- 2026-11-07: PR 4 Sonnet review reported three findings: withdrawal wording could misclassify unrelated spending and credits, pending withdrawals inflated Home unlogged, and backup cash sums could overflow. Added regression coverage and fixes; the coordinator reports Sonnet exercised the cash browser flow, while phone, real ATM messages and real SQLite migration remain unverified.
- 2026-11-07: PR 4 Sonnet second review found withdrawal false positives remained. Replaced the heuristic with explicit ATM/cash anchors and failure, reversal, promotional and non-cash rail exclusions; ATM reversals parse as credits and failed withdrawals are skipped. Invented wording regression coverage added; real ATM formats and Sonnet re-review remain unverified.
- 2026-11-07: PR 5 follow-up adds direct payee taps, reversible merges between alias groups, bounded alias storage and safe totals, and nets linked refunds against purchases. Invented browser data verified entry and direct-row navigation, merge, reversal and rule save; Sonnet, real SQLite and phone verification remain pending.
- 2026-11-07: PR 5 Sonnet review requested changes; alias import conflicts now skip individual links, rule categories match direction and specific names, cash totals/count follow month totals, page grouping is memoized and the alias cap has a clear error. Tests cover the reported cases; Sonnet re-review, real SQLite and phone verification remain pending.
- 2026-11-07: PR 6 parser regression fixed: promo words no longer skip real payments, and only block bills. OpenAI usage limit reached during this work, so the orchestrator committed the worker's finished, tested change.
- 2026-11-07: PR 6 completed-payment fix: `debit`, `purchase`, `deposited`, `refunded`, `reversed`, `successful`/`successfully` and "thank you for your payment" before the first due phrase now keep a message a transaction, so payments reach the ledger instead of becoming bills. Red first: 6 new `bills-completed` rows returned `kind: 'bill'`; after the parser fix `pnpm typecheck` and `pnpm test` pass (21 files, 583 tests), and the 22 bill rows copied from the existing tables stay bills. Real SMS formats and phone behaviour remain unverified.
- 2026-11-07: PR 6 credit-direction fix: `debit` no longer matches "debit card" in the completed or debit regexes, `used for` counts as debit wording, and success words only count as debit when the message has no credit word, so card credits and refunds stay `in` while card spending, recharges and debits stay `out`. Red first: 6 new credit rows returned `out`; after the parser fix `pnpm typecheck` and `pnpm test` pass (21 files, 595 tests), and the earlier 28 `bills-completed` rows are unchanged. Real SMS formats and phone behaviour remain unverified.
- 2026-11-07: PR 7 `feature/quick-add` built locally: a fixed-grammar phrase reader (`src/domain/quickAdd.ts`) takes one amount, at most one date and the remaining words as payee; it refuses multiple amounts, invalid numbers or dates, and input over 120 characters. A matched saved rule preselects the category, otherwise the screen asks, and every save is previewed and goes through `addManualTxn`. Red first: the new suite failed on a missing `./quickAdd` module, then 25 parser tests passed, covering decimals, commas, dates, rules, ambiguity and 100,000-character input. `pnpm typecheck` and `pnpm test` pass (22 files, 620 tests); the web flow was exercised in a browser, so phone verification and Sonnet review remain pending. Every #5 done-when item is met, so the PR body says Closes #5.
- 2026-11-07: PR 8 `feature/calendar-view` built locally: a month calendar shaded by daily spending, hatched pending days, a day panel of entries, and no-spend streaks. `monthTotals.spent` now sums the same `spendingByDay` the calendar uses, so daily totals add up by construction; a day with an unlogged payment, a future day, and days before the earliest SMS start point, entry, message or bill never count as no-spend. Red first: the new suite failed on a missing `./calendar` module; a mutation that dropped the unlogged and tracking guards then failed the two "done when" assertions. `pnpm typecheck` and `pnpm test` pass (23 files, 627 tests). Browser verified with invented data, server stopped. #6 stays open because the month start day setting does not exist; review and phone testing remain pending.
- 2026-11-07: PR 9 `feature/subscription-watch` built locally: a pure `detectRecurring` in `src/domain/recurring.ts` spots monthly (3 charges) and yearly (2) patterns, rejects irregular intervals and amounts, and reports two-charge payees as too little history to judge. Suggestions are never added automatically; a dismissal is stored per payee in the schema 6 `subDismissals` collection, survives backup, and only lets the suggestion return when the amount or cycle changes. Price changes are read from the old `subscriptionPrevAmount` kept on the linked entry and shown on Home, Subscriptions and the detail screen; overdue charges are flagged; a 90-day "still using this?" review totals the yearly cost. Red first: both new suites failed on missing modules, then `pnpm typecheck` and `pnpm test` pass (25 files, 647 tests). Browser verified with invented data: Home and Subs alerts, accepting and dismissing a suggestion, the review, and the price-change detail; server stopped. Not run on a phone; review pending. Every #7 done-when item is met, so the PR body says Closes #7.
- 2026-11-07: PR 9 review fixes: `mergePlan` now handles `subDismissals` separately, keeps one row per payee and caps imported dismissals at `MAX_DISMISSALS` with a conflict, so merging cannot produce a backup that `validate` refuses; `subscriptionWatch` only alerts on price changes from the last 45 days while `priceChanges` keeps the full history for the subscription detail; `detectRecurring` judges only the latest six charges, so an old pause no longer hides a current plan and `count` is the number judged. Red first: four new tests failed (100+5 merge cap, duplicate dismissal key, old-gap pattern, 46-day alert), then `pnpm typecheck` and `pnpm test` pass (25 files, 652 tests). Browser verified the 45-day cutoff, the detail's full history and the six-charge suggestion with invented data; server stopped. Phone and review remain pending.
- 2026-11-07: User skipped PR 10 (#8) and PR 11 (#9) for now. The stack ends at PR 9.
- 2026-11-07: Raised the app to versionCode 2, version 1.1.0, for the stack release.
- 2026-11-07: Stack complete at #19, within the scope the user set. Built release APK 1.1.0 and wrote the final report and phone checklist above.
- 2026-11-08: User asked for saved people and groups of events. Brainstormed, confirmed all recommended options, and wrote `EVENTS-GROUPS-PLAN.md` with six PRs. No code. Waiting for the user's go-ahead, and for fixes from their phone test of 1.1.0.
- 2026-11-09: User is using the 1.1.0 APK with real data and asked for safer upgrades and imports. Confirmed: no automatic backup files, phone wins on import conflicts with a per-record override. Open: whether to keep a local copy before each migration. Wrote `MIGRATION-SAFETY-PLAN.md` as PR 0 ahead of People. No code.
- 2026-11-10: User confirmed keeping a local copy before each migration and before Replace. `MIGRATION-SAFETY-PLAN.md` is fully decided and awaiting the go-ahead for PR 0.
- 2026-11-10: User said start, run the whole plan and build the APK. PR 0 (migration safety) built on `feature/migration-safety`: 668 tests pass, and the browser check with invented data passed. Next: People, PR 1.
- 2026-11-10: PR 1 (people) domain on `feature/people`, stacked on PR 0: `people` collection at schema 7, migration linking every debt to a person, picker resolve in `addDebt` and review "lent", backup validation and merge. 710 tests pass. Decisions in `KNOWN-GAPS.md` under People.
- 2026-11-10: PR 1 screens: People (search, add, archive, merge suggestions with Apply), person page, person picker in Add debt and review "lent", People button on Debts, duplicates line on the Home upgrade card. Browser check with an invented schema-6 database passed. In dev, StrictMode took two upgrade copies 1 ms apart (PR 0 path, not investigated).
- 2026-11-10: PR 2 (groups and events) domain on `feature/groups-events`, stacked on PR 1: `groups` and `events` at schema 8 (migration adds nothing), member rules incl. decision 3, `activeEvents`, backup validation and merge. 766 tests pass. Decisions in `KNOWN-GAPS.md` under Groups and events.
- 2026-11-10: PR 2 screens: Events button on Debts, Groups and events list, group page (members via the person picker, its events, new event), event page (members with the "also adds them to <group>" hint, dates, budget, simplify, archive, delete), memberships on the person page. Browser check with an invented schema-7 database passed: update card 7 to 8, group with 3 members, 2 events with subsets, a non-member added to an event joined the group, person page lists memberships. 766 tests pass.
- 2026-11-10: PR3–PR6 implemented locally on `feature/shared-expenses`: schema 9 shared expenses, schema 10 settlements, split-aware debts/balances, SMS review actions, and group summaries. Typecheck and full suite pass (31 files, 845 tests). Browser checks covered an equal split, group summary, settlement, an invented outgoing SMS that created a shared expense with only the user's share in spending, and the person page after a group settlement. A red-first regression caught and fixed the shared-balance direction. Final release APK 1.2.0 built and inspected; phone verification remains pending.
- 2026-11-10: Pushed `feature/shared-expenses` at `ef6da68` and opened stacked PR #23 against #22. PR #23 is open and mergeable; no CI checks are configured. PRs #20–#23 remain unmerged. APK 1.2.0 is local and ready for the user's phone checklist.
