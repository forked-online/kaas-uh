# Status

**Now:** Milestones 1-6 of `PLAN.md` merged to local `main`, not pushed. V2 planning continues on `feature/v2-control-center`. Tested on an Android 15 emulator, plus a partial phone test by the user.
**Next:** implement `ISSUES-STACK-PLAN.md`, PR by PR. Resume steps: `README.md`.

- V1 prototype: `prototype/kaasu-prototype.html`, https://app.superset.sh/page/kaasu-budget-tracker-prototype-7j2wow
- V2 overview: `prototype/kaasu-v2-overview.html`, https://app.superset.sh/page/kaasu-v2-plan-q2gckz
- V2 prototype: `prototype/kaasu-v2-prototype.html`, https://app.superset.sh/page/kaasu-v2-prototype-zy2cwl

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
