# V2 recommended approach

Status: approved by the user on 2026-11-07, with the first draft's feature cuts reversed. Answers are recorded in `../V2-QUESTIONS.md`. Extra features 1 to 9 were chosen and are GitHub issues #1 to #9, numbered the same as the table below.

Basis: the user said Kaasu is, for now, an experimental budget tracker built exactly for them, with many advanced features. Code references were read on 2026-11-07.

## Principle

Build for one user, with no limit on features. Every advanced feature stays. Work that only serves other people, such as a public release, waits.

Rules that follow:

1. **Controls ship one level down.** The user wants the controls, so each one arrives with its feature and stays out of the way of daily use.
2. **Tune to the user's real SMS.** Support their banks and their message formats, tested with a masked corpus of their own messages.
3. **Experiment freely, but protect the ledger.** Entries and debts are real financial history. New analysis features only read that data and keep their own records separately, so a failed experiment can be switched off or deleted without harm.
4. **Live on each release.** Use each release on the real phone for about a week before starting the next. Real use replaces guessed priorities.

## Cut or deferred

The first draft cut several features. The user wanted to keep most of them, so these are back in scope:

| Item | Release |
|---|---|
| Presets | 1.3 |
| Message-type switches, minimum amount | 1.3 |
| Per-type notification and lock-screen settings | 1.3 |
| Month start day | 2.1 |
| Full rule builder | 2.2 |
| Budget rollover | 2.2 |
| Home layout and feature switches | 2.2 |
| Control Center prototype round | Before implementation |

Still deferred, because they serve other people:

- Licence, name check and public release work
- Languages and regional formats, unless the user's own banks need them
- Further polish of the restricted-settings guidance

## Architecture choices

- **Keep the JSON `records` table and in-memory state.** One person's data should stay small. Add a schema version and pure migration functions rather than a relational rewrite. Test with several years of generated data to confirm. Size and speed are not yet measured.
- **Two-step native SMS API.** `listSenders` returns sender names and counts with no message text. `read` takes approved senders and returns text only for those. This delivers consent, the preview and native filtering in one small change to `SmsInboxPlugin`, and stops `AppStore.tsx` reading every sender's message.
- **Keep the parser in JS only.** Native code filters by sender and date.
- **Keep the text of saved payment messages.** Skipped messages are still never saved. Stored text lets parser fixes and Teach Kaasu reprocess history, so accounts and balances can be backfilled. It raises the value of encryption and the app lock, which stay planned.
- **Instant capture uses one writer.** With the app closed, JavaScript isn't running, so `V2-PLAN.md`'s idea of having the receiver trigger the JS parser does not cover that case.
  1. The receiver checks the sender against the allowlist and posts a notification.
  2. Tapping a category records `{ nativeId, categoryId }` in a small native queue, without touching SQLite.
  3. On next open, JS scans and applies the queue through the existing `logMessage`.
  4. Any amount shown in the notification comes from a small display-only native regex. If it fails, the notification is generic.

## Release order

Accounts and Events & Friends move earlier, because the user asked for per-account tracking and Events is the headline feature. Each release is safe to stop at.

| Release | Contents | Why here |
|---|---|---|
| 1.1 Trust | Sender and start-date consent, preview, backlog triage, counts-only log, pause, schema versions and migrations, edit any entry, balance extraction, masked SMS corpus | Fixes the reported problem and makes real data safe to depend on |
| 1.2 Accounts | Per-account tracking and balances, Truth Check where a balance is available, Teach Kaasu | `Message.account` already exists and `Txn.messageId` links to it, so accounts can be derived from existing entries |
| 1.3 Instant | Instant capture, automatic backup when the app opens if the last one is over 7 days old, app lock | Removes the daily friction, and protects a growing dataset |
| 2.0 Together | Events & Friends, debts moved into friend balances | Needs only the foundation work |
| 2.1 Foresight | Safe-to-spend, forecasts, goals, EMIs, Ask Kaasu | Needs about 30 days of clean history |
| 2.2 Polish | Widgets, undo history and trash, Money Story, database encryption, rule builder, budget rollover, Home layout and feature switches | Encryption comes late because of its migration risk, and requires a backup first |

## Proposed answers

Recorded in `../V2-QUESTIONS.md`.

## More features: candidates

The user chose 1 to 9, and left out 10 and 11. Most are ideas from general knowledge of budgeting apps, and none has been tested.

| # | Feature | What it does | Release |
|---|---|---|---|
| 1 | Bills from SMS | Turns "payment due" messages, which the parser skips today, into due-date reminders such as credit card bills | 1.3 |
| 2 | Refund matching | Links a refund to its original purchase and nets it out of spending | 1.2 |
| 3 | Cash wallet | An ATM withdrawal fills a cash balance, and Kaasu asks where it went | 1.2 |
| 4 | Payee pages | Lifetime history, totals and habits for each payee, like the friend pages | 1.2 |
| 5 | Quick add | Type "tea 20" to log an entry, parsed offline | 1.3 |
| 6 | Calendar view | Spending heatmap by day, with no-spend streaks | 2.1 |
| 7 | Subscription watch | Detects new subscriptions, price rises and forgotten ones | 2.1 |
| 8 | Salary-day plan | When salary arrives, plan bills, EMIs, goals and spending money | 2.1 |
| 9 | Receipts and warranties | Attach a photo to an entry, with warranty and renewal reminders | 2.2 |
| 10 | Investments from SMS | Tracks SIPs and other investments toward net worth | 2.2 |
| 11 | Year-end report | Offline yearly summary as a PDF, including tax-relevant entries | 2.2 |

## Only the user can answer

- A1 follow-up: were most queued items real payments, or was there junk?
- A3: phone model and Android version.
- A4: bank names, and masked samples including one with a balance.
- D3: which features are untouchable.
- D4 and J6: reactions to the prototype and look.
- F5: the month start day.
- G8: UPI address.
- I2: buffer amount for safe-to-spend.
- I3: anything wanted from Goals and EMIs that the prototype lacks.

## Findings from the code

- `parser.ts` doesn't extract balances, so balance capture is new work.
- `parser.ts` takes the first currency amount in a message. A message that mentions a balance before the transaction amount would be misread. Check against real samples.
- `parser.ts` accepts any non-personal sender with an amount and a money word, and `ingestInbox` queues all of them. This may explain why the first queue felt long. Sender approval should reduce it, unconfirmed until the A1 follow-up.
- `parser.ts` finds accounts only after `a/c`, `acct`, `account` or `card`. Check against real samples.

## To verify before building

From memory or not yet tested:

- Sender address format on the user's phone. Indian bank senders are expected to vary by prefix, such as `VM-HDFCBK` and `AD-HDFCBK`, so approval should match the core name. Check with `listSenders`.
- `RECEIVE_SMS`, receiver setup and how restricted settings apply to it. Check Android docs, then test on the phone.
- Notification action limit, expected to be 3.
- Reliability of the receiver on the user's phone, including battery savers.
- Whether folder access granted through the storage picker survives reboots and app updates.
- `upi://pay` QR on real apps.
