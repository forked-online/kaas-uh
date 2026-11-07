# V2 control brainstorm

Raised by the user on 2026-11-07 after testing V1: once SMS permission was given, the app indexed their SMS with no say in it. They asked for more control across the whole app and its workflows.

Decisions live in `../V2-QUESTIONS.md`. The resulting epic is E12 in `../V2-PLAN.md`.

## What V1 does today

Read from code on 2026-11-07. Not yet compared with what the user saw on their phone (question A1).

| Behaviour | Where |
|---|---|
| First scan starts as soon as permission is granted, with no preview | `src/ui/moneyScreens.tsx`, `allow()` |
| It reads every inbox message from the last 30 days, from every sender | `FIRST_SCAN_DAYS`, `src/domain/ledger.ts:7`, and `SmsInboxPlugin.java:58` |
| All of those messages, including OTPs and personal ones, reach JavaScript memory before being filtered | `src/store/AppStore.tsx:90` |
| Skipped messages are not saved. Payment messages are saved with full text | `ingestInbox`, `src/domain/ledger.ts` |
| Every saved payment goes into the review queue, which can be long after a first scan | `pendingMessages` |
| While open, it rereads the last 3 days every 30 seconds | `FOREGROUND_SCAN_MS`, `SCAN_OVERLAP_MS` |
| Replacing data from a backup rescans the last 30 days | `applyReplace`, `src/domain/backup.ts` |

The only control today is one on/off switch in Settings.

## The limit we can't remove

Android's `READ_SMS` is all-or-nothing, so the OS can't grant access to selected senders or dates. Kaasu can only limit itself. That makes the promise "Kaasu chooses not to read", enforced in our own native code and open to inspection, not an OS guarantee. Copy must say this honestly.

Basis: Android's permission model as understood, not re-checked in current docs. Confirm before writing user-facing claims.

## Principle

Nothing happens to your data or attention without a rule you chose, and every rule can be seen, changed and undone.

To avoid drowning people in settings:
- Offer 3 presets on first run, with detail one level down.
- Explain each control by its result, such as "47 messages would be added", before it applies.
- Prefer undo over confirmation dialogs, except for deletion.

## Layer 1: SMS intake

Directly addresses the report.

1. **Consent before reading.** Permission no longer starts a scan. The user first chooses a start point: from now on, 7, 30 or 90 days, a custom date, or a selected sender's history.
2. **Dry run.** Show counts by sender, with an amount range, and save nothing until confirmed. Example: "HDFC: 24 payments, ₹31,200".
3. **Sender control.** Modes: approved senders only, or everything except blocked senders. A new sender asks once.
4. **Filter in native code.** Apply sender and date rules in `SmsInboxPlugin` or the receiver, so excluded and personal messages never reach JavaScript. This needs a shared sender rule, tested on both sides.
5. **Message-type rules.** Separate switches for UPI, cards, ATM, wallets, EMI, refunds and salary, plus a minimum amount.
6. **Storage choice.** Keep full text, keep extracted details only, or delete text after logging or after N days. Trade-off: without text, Teach Kaasu can't reprocess old messages, and the "original message" view goes away. Duplicate detection needs a reference to be kept, ideally hashed.
7. **Pause and forget.** Pause tracking for a period. Delete stored messages by sender or date, without deleting entries. Show how to revoke the Android permission.
8. **Activity log.** "Last check: read 12, kept 2, skipped 10", with counts by reason and never skipped message text.
9. **Scan timing.** On open only, while open, or instant capture. Stop rereading a 3-day window every 30 seconds if the user prefers, at the cost of less protection against delayed SMS.
10. **Backlog triage.** Log the small ones together, ignore everything before a date, or apply a rule to all. A long first queue shouldn't feel like homework.

## Layer 2: Workflow

- **Autopilot per payee or category.** Always ask, suggest, or log automatically. A level can be raised after repeated identical answers, only with the user's OK.
- **Rule builder.** If sender, payee, amount, time or account match, then set category, event or friend, or ignore. Test against history before saving, set the order, and undo.
- **When Kaasu asks.** Immediately, an evening digest, or a weekly review. Quiet hours and snooze per item.
- **Notifications by type.** Payments, debts, subscriptions, budgets, backups and insights each get on or off, a time and privacy level.
- **Lock screen and widgets.** Choose amount, payee or a generic line.
- **Debt reminders.** Repeat pattern per person, and editable message templates.
- **Event behaviour.** Auto-suggest by date, sticky mode, or manual only. Default split per event.
- **Money rules.** Month start day such as salary day, budget rollover, what safe-to-spend includes, buffer size, and how shared expenses count.
- **Your layout.** Home modules, tab order, modules on or off, categories edited, merged, hidden and reordered.
- **History and undo.** A log of every change, with undo. A trash with a restore period. Bulk edit in Activity.

## Layer 3: Data and privacy

- Choose what a backup or export includes, such as excluding message text, or sharing one event's summary.
- Backup schedule, location and how many copies to keep.
- Delete by date range, by module, or everything.
- Lock timing, veil by default, hide screenshots.
- A permissions screen stating what each permission is used for and what turning it off breaks.

## Presets

| Preset | Starting history | Senders | Text | Asking | Feel |
|---|---|---|---|---|---|
| **Private** | From now on | Approved only | Details only | Daily digest | Least data, more manual setup |
| **Balanced** (recommended) | Choose after dry run | Suggested banks, you confirm | Kept 90 days | Immediately | Good default |
| **Autopilot** | 90 days after dry run | All except blocked | Kept | Only for new payees | Least effort |

These are proposed values, and they need the user's input.

## Trade-offs to decide

- **Control against safety.** A narrow sender list or "from now on" can miss real payments, which is the core worry in the original brief. Show this: "A new bank would be missed. Kaasu will ask when one appears", but asking needs at least sender names to be seen, so approved-only mode must read the address of new messages.
- **Privacy against features.** Foresight needs history, Truth Check needs balance text, and Teach needs stored text. Each control should say what it turns off.
- **Control against complexity.** Every setting adds states to test, including backup format and merge behaviour.
- **Native against JS filtering.** Native filtering gives the stronger promise, but it means parser or sender logic in two languages. Recommended: native code does only sender and date filtering, with the parser staying in JS.

## Suggested scope

- **1.1, ship soon:** consent before reading, dry run, sender control, native filtering, activity log, pause, delete stored messages, backlog triage.
- **2.0:** presets, storage choice, when Kaasu asks, notification settings, lock-screen privacy.
- **2.1 onward:** rule builder, autopilot levels, undo history, layout, money rules.
