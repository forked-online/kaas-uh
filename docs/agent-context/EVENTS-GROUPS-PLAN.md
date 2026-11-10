# People, groups and events plan

Status: decisions confirmed by the user on 2026-11-08. No code written. Waiting for the user's go-ahead to start PR 1. The user is phone-testing the 1.1.0 stack meanwhile, so fixes from that test may land first.

This extends epic E5 in `V2-PLAN.md`. Where the two differ, this file wins. Rules for every PR: `RULES.md`. Stack mechanics: `ISSUES-STACK-PLAN.md`.

## What the user asked for

1. Debts, events and groups should use saved contacts. Add a person once, reuse them next time.
2. A group is a group of events. Example: "Diwali" is a group with members, and inside it are several events, each with the members who took part. Each expense can be split among them, or overridden by adding or removing people and changing amounts.

## Decisions

| # | Decision | Source |
|---|---|---|
| 1 | Contacts are a saved People list inside Kaasu. The user types a person once and picks them from a search list everywhere. Android's contact picker as an optional import is a later PR, and needs verifying first | confirmed 2026-11-08 |
| 2 | A group is optional. A standalone event is allowed. A group is a container with shared members | confirmed |
| 3 | Adding someone to an event who isn't in its group adds them to the group | confirmed |
| 4 | Settling is per group, with each person's lifetime total always visible | confirmed |
| 5 | Existing debts become part of a person's balance. The Debts screen and "ask on" reminders stay as a view of it | confirmed |
| 6 | One payer per expense, either the user or a member. A payment from one member to another can be recorded, because the fewest-payments plan needs it | confirmed |
| 7 | Only the user's share counts as spending. A ₹6,000 bill for 4 people shows ₹1,500 | G1, earlier |
| 8 | When a friend pays and the user owes a share, it counts as spending immediately | G2 |
| 9 | Settle plans simplify across the group, with an option to turn it off per event | G3 |
| 10 | Split types: equal, exact amounts, shares. Percentages later | G4 |
| 11 | A payment may be suggested for an active event, and the user confirms | G5 |
| 12 | People are typed by hand | G6 |

Not asked, so a default applies: whether to message people from the app. Default is no. A person may store an optional phone number for later, and nothing in this plan sends anything.

## The model

```
Person   → Group (members) → Event (members, default = group's) → Shared expense → Balances → Settlements
```

The user is always the id `'me'` and is never a Person. Amounts are integer paise.

New stored collections, each added the way `src/domain/schema.ts` describes, with `since` set to the schema version it arrives in. Schema is 6 on `main` as of `d23cf0a`.

| Collection | Fields | Caps | Arrives in |
|---|---|---|---|
| `people` | id, name, phone (optional), archivedAt (optional) | 500 people, name up to 80 characters | PR 1, schema 7 |
| `groups` | id, name, memberIds, archivedAt (optional) | 200 groups, 50 members | PR 2, schema 8 |
| `events` | id, groupId or null, name, memberIds, startDate and endDate (optional), budget (optional), simplify | 500 events, 100 per group | PR 2, schema 8 |
| `sharedExpenses` | id, eventId, paidBy (`'me'` or a person id), total, date, payee, note, method, shares (who and amount, sums to total), txnId, messageId (optional) | 5,000 expenses | PR 3, schema 9 |
| `settlements` | id, groupId or null, from, to, amount, date, note, txnId and messageId (optional) | 5,000 settlements | PR 4, schema 10 |

Changes to existing records:

- `Debt` gains `personId: string | null`. The `person` text stays. Added in PR 1 by a migration.
- `Txn` gains `sharedExpenseId: string | null`. Added in PR 3 by a migration, and the user's share entry carries it.

Each PR validates its collection in `src/domain/backup.ts` the way `payeeAliases` and `bills` do, with caps checked before allocating, and merges by id with the phone winning conflicts. A merge must never refuse a whole import over one bad record.

## Rules the code must follow

- **Equal split:** each person gets floor(total ÷ people). The remaining paise go one each to the payer first, then the others in member order, so shares always sum to the total.
- **Shares split:** largest-remainder method on the weights, with the same tie order.
- **Exact split:** amounts must sum to the total, otherwise reject. The screen shows what is left.
- **Balances:** for each person, what they owe the user is the sum of their shares in expenses the user paid, minus what the user owes them from expenses they paid, adjusted by settlements. The sum of every balance, including the user's, is zero. Property tests cover this with random splits.
- **Settle plan:** net each person's balance in a group, then match the largest debtor with the largest creditor repeatedly. That gives at most n−1 payments and clears every balance. With `simplify` off, each person settles against the original payers.
- **Totals:** the user's share is one ordinary entry in its category and month, counted by `monthTotals`. Other people's shares are not entries. Settlements are neither income nor spending, so use special categories that `monthTotals`, `categorySpend`, the calendar and payee pages already exclude, the way `lent` and `repay` work, and add tests for every reader.
- **Payer is a member:** the user's share becomes an entry immediately with no message, and nothing is added to the bank or cash.
- **Existing features:** shared entries are excluded from refund matching (`linkRefund`, `refundCandidates`) and cash tagging. List both as known gaps rather than half-support them.
- **Deleting:** the shared expense is the unit. Deleting it removes the user's share entry and returns any linked SMS to pending, as `deleteTxn` does for a message group today. Deleting only the user's share entry deletes the whole expense after a clear warning. A person with balances or history is archived and never deleted.

## Debts and people

- `deleteDebt`, `recordRepayment`, `markAsked` and the "Lent to friend" review path keep working unchanged. A debt now links to a person.
- The migration creates people from the distinct debt names, matched by trimmed, case-insensitive text. It does not merge "Arun" and "Arun Kumar" on its own. The user gets a list of suggested merges and applies them by choice. No debt or entry is rewritten, only `personId` is added, so the old data stays intact.
- A person's page shows their debts, their shared balances by group and event, and their lifetime total.

## SMS review

- `Decision` gains a `shared` kind. The review screen offers "Share it" next to Expense, with an event picker, who paid, and the split, defaulting to the active event if one matches the date.
- A credit SMS from a known member is suggested as a settlement, the way a credit from a debtor is suggested as "Debt repaid" today.
- A payment SMS that matches no event stays a normal expense. Nothing is shared automatically.

## PRs

PR 0 comes first: `MIGRATION-SAFETY-PLAN.md`, so People's migration lands on a safety net.

All stacked on `main`, each with tests first, a browser check with invented data, a full-diff review and a phone checklist. Keep the order.

1. **People and the debt link.** `people`, `Debt.personId`, the migration with a merge preview, a People screen (add, rename, archive, search), a person picker in Add debt and the review "lent" flow, and a person page. Done when: a V1 database and backup load, every debt gets a person, and nothing about existing debts changes.
2. **Groups and events.** `groups`, `events`, member rules from decisions 2 and 3, and screens to create and edit them.
3. **Shared expenses, splits and balances.** Manual entry first: payer, split methods, per-expense overrides, the user's share entry, and balances. Done when: the property tests above pass.
4. **Settlements and the settle plan.** Record payments, the fewest-payments plan with its off switch, and per-group settling with the lifetime total shown.
5. **SMS review integration.** The `shared` decision, the active-event suggestion and the credit-from-member suggestion.
6. **Group summary.** Totals by event, by member and by category for the group, with the user's share separate from the whole.

Later, each needing its own decision: optional Android contact picker (needs a native plugin, and a permission decision if it isn't the permission-free picker), merging two people, UPI QR (G8, needs the user's UPI address), and messaging from the app.

## Edge cases to cover

- A payer who is excluded from the split, such as someone who paid but didn't take part.
- An event with only the user in it, and a group with no events.
- A person archived while a balance remains: they stay visible in balances and are hidden from pickers.
- Renaming a person: history follows the person, not the old text.
- Two people with the same name: allowed, shown with their phone number or a suffix to tell them apart.
- A member added to an event after expenses exist: no earlier expense changes.
- A split that sums wrongly after editing: blocked with the amount left.
- An expense in a month other than today, and a future date.
- An expense total of ₹1 split among 3, giving 34, 33 and 33 paise.
- Backup merge where the same expense exists on both sides with different splits.
- A hostile backup with more people than the cap, shares that don't sum, or ids that don't exist.

## Open and unverified

- Android's permission-free contact picker is from memory. Verify in current docs before relying on it.
- Whether the user wants to message people from the app, and whether a phone number should be asked for when adding a person.
- The caps above are proposals.
- Nothing here has run on a phone. Every PR ends with a phone checklist, and real behaviour stays unverified until the user runs it.
