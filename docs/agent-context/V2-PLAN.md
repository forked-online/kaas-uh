# Kaasu V2 plan

Status: proposal awaiting the user's answers in `V2-QUESTIONS.md`. Do not start production code until approved.
Prototypes: `prototype/kaasu-v2-overview.html` and `prototype/kaasu-v2-prototype.html`. V1 baseline: `STATUS.md` and `KNOWN-GAPS.md`.

## Promise

Know where every rupee went, who owes what, and what you can safely spend today, with nothing leaving the phone.

## Constraints

- The APK keeps no `INTERNET` permission. No accounts, cloud sync, cloud AI or bank linking.
- Android only, sideloaded. Google Play's SMS policy rules it out.
- Money stays integer paise. SMS and imported files stay hostile input.
- Every new table needs a migration that preserves V1 data. Backups need a new version that still opens V1 files.
- Implementation follows TDD and the device test in `scripts/e2e-device.mjs`.

## Build order

```mermaid
flowchart LR
  F[E0 Foundation] --> C[E1 Instant Capture]
  F --> T[E2 Teach Kaasu]
  F --> V[E11 Vault]
  F --> X[E12 Control Center]
  X --> C
  F --> A[E4 Accounts]
  T --> R[E3 Truth Check]
  A --> R
  F --> E[E5 Events and Friends]
  A --> O[E6 Foresight]
  E --> Q[E7 Ask Kaasu]
  O --> Q
  O --> G[E8 Goals]
  C --> W[E9 Everywhere]
  E --> S[E10 Money Story]
  O --> S
```

| Release | Epics | Outcome |
|---|---|---|
| 1.1 | E0, E2, E12 part 1 | Solid on real SMS, you decide what gets read, and everything is editable |
| 2.0 | E1, E4, E3, E11, E12 part 2 | Captures instantly, reconciles, is locked down, and offers presets |
| 2.1 | E5, E9, E12 part 3 | Events, friends, widgets, rules and undo |
| 2.2 | E6, E7, E8, E10 | Forecasting, questions, goals and stories |

Recommendation: if the user wants Events & Friends sooner, move E5 to 2.0. It only needs E0.

## Epics

### E0 Foundation

- **Experience:** fixes from the phone test. Edit debts, subscriptions and any entry's amount or date.
- **Build:** schema versioning and migrations, backup format v2, shared entry model with `accountId`, `eventId` and tags.
- **Done when:** a V1 database and V1 backup upgrade with no data loss, tested with fixture files.

### E1 Instant Capture

- **Experience:** pay, and a notification appears with one-tap categories, even on the lock screen. If an event is active, it offers that event too.
- **Build:** manifest `SMS_RECEIVED` receiver protected by `BROADCAST_SMS`, native parser or a stored inbox marker, notification actions with a native handler that writes to SQLite. Add `RECEIVE_SMS`.
- **Risks:** OEM battery savers can delay delivery. Lock-screen amounts need a privacy setting. Native and JS parsers must not drift, so prefer the receiver only triggering a scan of the JS parser, or share test fixtures.
- **Fallback:** the V1 scan on open stays as the safety net.
- **Done when:** on the user's phone, a real payment produces the notification within seconds, with the app closed, and a tap logs it.

### E2 Teach Kaasu

- **Experience:** when a message is misread or missed, tap the amount and payee in the SMS. Kaasu creates a pattern and reapplies it to earlier messages.
- **Build:** versioned parser rules, user-made templates, sender trust and ignore lists, a corpus of masked real messages as fixtures.
- **Risks:** skipped messages are not stored by design. A "possible payment" list must store only messages with money wording, and never OTPs.
- **Done when:** a taught format parses future messages, and hostile patterns can't hang the app.

### E3 Truth Check

- **Experience:** compare the balance the bank reports by SMS with Kaasu's number. Any gap shows hatched, and resolving each cause heals it.
- **Build:** balance extraction per sender, per-account ledger, gap-finding heuristics, adjustment entries.
- **Risks:** depends on banks including balances in SMS, which needs checking on the user's real messages. Timing differences between messages can cause false gaps.
- **Done when:** a seeded gap is fully explained in tests, and works on at least one of the user's real accounts.

### E4 Accounts and Net Worth

- **Experience:** banks, cards and cash with a net worth view. Transfers between your own accounts and credit card bill payments don't count as spending.
- **Build:** accounts mapped from masked numbers in SMS, transfer pairing, card liability.
- **Risks:** a transfer can look like two unrelated messages, so pairing is suggested for confirmation until trust is earned.
- **Done when:** paying a card bill never double-counts its purchases in tests.

### E5 Events and Friends

Requested by the user on 2026-11-07. Headline feature.

- **Experience:**
  - Create an event such as a trip, wedding, birthday or festival, on your own or with friends. Set a date range and optional budget.
  - While an event is active, new payments offer "Add to Goa trip" in one tap.
  - Log who paid and split it equally or unequally. Kaasu shows the fewest payments needed to settle.
  - Collect with a UPI QR drawn on the phone, and recognise the matching credit SMS.
  - Every friend has a lifetime page: net balance, events together, history and typical time to repay.
  - Repeat events form a series, such as Diwali 2024, 2025 and 2026, compared by year and category.
- **Build:** `events`, `eventExpenses`, `friends`, `settlements`, migration of V1 debts into friend balances, minimum-transfer settle algorithm.
- **Decisions needed:**
  - When you pay ₹6,000 for 4 people, does personal spending show ₹1,500 (recommended) or ₹6,000?
  - When a friend pays and you owe a share, does it count as spending immediately (recommended) or only when you pay them back?
  - Should settle plans simplify across the group (recommended) or keep each person's debt to the original payer?
- **Risks:** UPI apps and banks may limit QR payments for some accounts. Test `upi://pay` QR on real apps. It cannot confirm payment by itself, so confirmation comes from the credit SMS or the user.
- **Done when:** property tests show balances sum to zero, with no rupee lost to rounding, and settle plans clear all balances.

### E6 Foresight

- **Experience:** a daily safe-to-spend figure, month-end forecast, what-if slider for a planned purchase, unusual-spend alerts, and recurring payment detection.
- **Build:** on-device statistics using history, bills and subscriptions. No machine learning needed at first.
- **Risks:** thin history gives poor forecasts, so show a range or wait for about 30 days of data.
- **Done when:** back-tests on stored history report forecast error, and low-data states are labelled.

### E7 Ask Kaasu

- **Experience:** type "tea last month" or "what does Arun owe me" and get an exact answer, with its entries, offline.
- **Build:** a deterministic query grammar over local data, aware of categories, dates, friends and events. Optional on-device model is a later spike.
- **Risks:** it must say when it doesn't understand, and must never guess a number.
- **Done when:** a table of question and expected answer tests passes.

### E8 Goals and Commitments

- **Experience:** savings jars with target dates, EMI and loan timelines with payoff dates, all reserved before safe-to-spend.
- **Build:** goals, loans, schedule calculation, link to E6.
- **Done when:** an extra contribution correctly moves the projected finish date in tests.

### E9 Everywhere

- **Experience:** home-screen widgets for safe-to-spend, active event and pending payments, quick settings tile, app shortcuts.
- **Build:** native `AppWidgetProvider`, a compact shared snapshot, `TileService`. Requires native Android code outside the WebView.
- **Risks:** widgets must not expose amounts unless allowed. Update frequency is limited by Android.
- **Done when:** widgets update after logging, and survive reboot, on the user's phone.

### E10 Money Story

- **Experience:** monthly and yearly animated recaps. Hide amounts before sharing an image.
- **Build:** insight generators from local data, offline image rendering, share sheet.
- **Done when:** every number shown traces to a test against seeded data.

### E11 Vault

- **Experience:** fingerprint or PIN lock, a privacy veil that hides every amount, an encrypted database, scheduled encrypted backups to a chosen folder, moving to a new phone, and a screen proving what the app can't do.
- **Build:** the installed SQLite plugin includes SQLCipher and biometric code, but it has not been exercised. Needs a Keystore-backed key, migration of the V1 unencrypted database, a storage-access folder and background work, and `FLAG_SECURE`.
- **Risks:** encryption mistakes can lose data, so test migration thoroughly and require a backup first. Folder backups rely on the user's own sync app.
- **Done when:** the database file is unreadable off-device, and upgrade, lock-out and restore are all tested on a device.

### E12 Control Center

Requested by the user on 2026-11-07, after V1 read their SMS as soon as permission was granted. Options and trade-offs: `research/v2-control-brainstorm.md`.

- **Experience:** nothing happens to your data or attention without a rule you chose. Pick a preset on first run, see what would change before it applies, and undo it later.
- **Part 1, SMS intake (1.1):** no reading until you choose a start point, a dry-run preview by sender, sender approval, native filtering, a counts-only activity log, pause, deleting stored messages, and backlog triage.
- **Part 2 (2.0):** presets, message-text retention, when Kaasu asks, notification and lock-screen settings.
- **Part 3 (2.1 onward):** rule builder, per-payee autopilot, undo history and trash, Home layout and feature switches, money rules such as month start day.
- **Build:** `SmsInboxPlugin` gains sender and date filters. Add a settings model with migrations, and include the settings in backups.
- **Risks:** Android's `READ_SMS` can't be limited per sender, so this is Kaasu limiting itself and copy must say so. Strict settings can miss real payments. Each setting adds states to test.
- **Done when:** in a device test with OTP, personal and excluded-sender messages, excluded text never reaches JavaScript, nothing is read before consent, and a preview's counts match what gets added.

## Not planned

Cloud sync, cloud AI, bank linking, payments from inside the app, and iPhone. They break the offline promise or the SMS core. iPhone's SMS limit is from memory and unverified.

## Open decisions

All tracked in `V2-QUESTIONS.md`.

## Evidence

- Verified in source: SQLite plugin 8.1.1 depends on `net.zetetic:sqlcipher-android` and `androidx.biometric`, and exposes `setEncryptionSecret`.
- Reported in weak sources, to re-check before building: SMS receiver setup and `BROADCAST_SMS`, and `upi://pay` parameters from a 2017 NPCI draft.
- Unverified: everything on the user's real phone, including balance wording in their bank SMS.
