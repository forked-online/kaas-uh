# V2 questions for the user

Status: on 2026-11-07 the user approved the one-user approach with "Yes", and said they like most of the earlier features and want more. Answers below record that approval, with cut features restored. The user may still change any of them. Open: D3, D4, I2, I3, J6, and the follow-ups in `research/v2-recommended-approach.md`.

**For the next agent:** background on these answers is in `research/v2-recommended-approach.md`. Go through what's still open with the user, a few at a time, and start with "Answer these first". Don't assume the recommended option was accepted. Record each answer on its `Answer:` line, then move lasting decisions into `V2-PLAN.md` and `STATUS.md`. Background: `research/v2-control-brainstorm.md`.

**For the user:** short replies are fine, such as "A1: ..." or "Rest: use your recommendations". Recommended options come first.

## Answer these first

These change the shape of everything else.

### A. Your V1 phone test

**A1. What did you see when it indexed your SMS?**
Code says it reads every message from the last 30 days. You said "entire", so we should check whether something behaves differently on your phone. How many payments appeared, and how far back did they go?
Answer: It went back 30 days, matching the code. The number of items felt like too many. Exact count not given.

**A2. Did anything break or feel wrong?**
Misread messages, missed payments, reminders, backup, install steps, anything. Please mask account details.
Answer: Nothing yet.

**A3. Which device and Android version, and did the restricted settings block appear?**
Answer: The block appeared, and the user overrode it in Settings. Device and Android version not given.

**A4. Which banks and apps send your payment SMS, and do those messages include a balance?**
Truth Check depends on this. A few masked samples would help.
Answer: Messages sometimes include a balance. The user also wants tracking per bank account, with each account maintained. Banks and samples not given.

### B. Who is this for?

**B1. Who will use Kaasu?**
You've said both "personal" and "for everyone" and "the client". This decides distribution, support, privacy duties and how much polish matters.
1. Just me for now, others maybe later (recommended)
2. Me plus a few friends or family, sharing the APK
3. A public product

Google Play generally restricts SMS permissions to default SMS apps, so a public release could need a different distribution route or SMS design.
Answer: Option 1. First answered as friends and family plus FOSS, then changed the same day: for now, an experimental project only for the user, with many advanced features.

### C. SMS control

**C1. What should happen right after SMS permission is granted?**
1. Nothing is read until you choose a start point and see a preview (recommended)
2. Read only from that moment on, with history as an optional import
3. Keep today's automatic 30-day scan

Answer: Option 1. Nothing is read until a start point is chosen and a preview is shown.

**C2. Which senders may Kaasu process?**
1. Suggested bank senders that you confirm, and it asks about new ones (recommended)
2. Only senders you approve by hand
3. Everything except senders you block

Stricter options can miss a payment from a new bank unless Kaasu at least checks sender names on new messages.
Answer: Option 1, confirming from the phone's own sender list.

**C3. How strict should "not reading" be?**
1. Native code drops excluded senders, so their text never reaches the app's main code (recommended)
2. Filter in the app's main code, which is simpler but a weaker promise

Android's permission itself can't be limited to some senders, so this is Kaasu limiting itself.
Answer: Option 1, native filtering.

**C4. Should this ship in 1.1, before other V2 work?**
1. Yes, as the top priority for 1.1 (recommended)
2. Put it in 2.0 with the other control features

Answer: Option 1, top priority for 1.1.

### D. Scope and order

**D1. How much control do you want overall?**
1. Three presets on first run, with detailed controls one level down (recommended)
2. Everything visible in one Control Center
3. Only SMS and privacy controls for now

Answer: Option 1. Presets with detailed controls one level down, delivered across releases.

**D2. Which release should Events & Friends be in?**
1. 2.1, after capture and accuracy (recommended)
2. 2.0, because it matters most to you
3. First, right after Foundation

Answer: Its own release, 2.0, before forecasting.

**D3. If time runs short, what gets cut first?**
Recommended order: Money Story, then Goals and EMIs. Which features are untouchable for you?
Answer:

**D4. Which V2 prototype screens did you like or dislike?**
Prototype: https://app.superset.sh/page/kaasu-v2-prototype-zy2cwl
Plan: https://app.superset.sh/page/kaasu-v2-plan-q2gckz
Answer:

## SMS detail

**E1. What should the first-scan choices be?**
Recommended: from now on, 7, 30 and 90 days, a custom date, and all history only with a clear warning.
Answer: From now on, or a chosen date, with no warning needed.

**E2. How much message text should be stored?**
1. Keep text for 90 days, then keep only extracted details (recommended)
2. Always keep text
3. Never keep text

No text means no "original message" view, and Teach Kaasu can't reprocess old messages.
Answer: Option 2. Always keep the text of saved payments. Skipped messages are still never saved.

**E3. How should a long first review queue work?**
1. Offer "Ignore older than a date", batch logging and rules before starting (recommended)
2. One at a time, as now
3. Auto-log with best guesses and let me correct them

Answer: Option 1.

**E4. Which message types should be on by default?**
UPI, cards, ATM, wallets, EMI, refunds, salary. Recommended: all on, each with its own switch. Should there be a minimum amount?
Answer: All on, each with its own switch, and an optional minimum amount.

**E5. How often may it check while the app is open?**
1. On open and every 30 seconds, narrowed to approved senders (recommended)
2. Only when opened or pulled to refresh

Answer: Option 1 until 1.3, then on open plus instant capture.

**E6. Is a counts-only activity log enough?**
Example: "Read 12, kept 2, skipped 10". Recommended: yes, because logging skipped text would store exactly what you don't want stored.
Answer: Yes.

## Workflow control

**F1. When should Kaasu ask about a payment?**
1. You choose per preset, defaulting to immediately (recommended)
2. Always immediately
3. Always in a daily digest

Answer: Option 1, defaulting to immediately.

**F2. May Kaasu log payments without asking?**
1. Only after you approve it for that payee, for example after 3 identical answers (recommended)
2. Never
3. Whenever it's confident

Answer: Option 1.

**F3. Do you want a full rule builder?**
If sender, payee, amount or time match, then set category, event or friend, or ignore.
1. Yes, starting simple, with a test against history before saving (recommended)
2. Just "Always use this" as in V1

Answer: Option 1, in 2.2. Until then, "Always use this" extended to events and friends.

**F4. Which notifications matter, and when are quiet hours?**
Payments, debt asks, subscriptions, budgets, backups, insights. Recommended: each can be turned off, with quiet hours from 10pm to 8am.
Answer: Each type can be turned off, with quiet hours from 10pm to 8am.

**F5. Should the month follow the calendar or your salary date?**
1. A start day you choose, defaulting to the 1st (recommended)
2. Calendar months only

Answer: Option 1. Start day still needed from the user.

**F6. Should unused budget roll over?**
1. Off by default, per category (recommended)
2. Never
3. Always

Answer: Option 1.

**F7. How customisable should the app's layout be?**
1. Reorder or hide Home modules and turn whole features off (recommended)
2. Fixed layout

Answer: Option 1, in 2.2.

**F8. How should mistakes be undone?**
1. Undo history for changes, and a 30-day trash for deletions (recommended)
2. Short undo after each action only

Answer: Option 1, in 2.2.

## Events & Friends

**G1. You pay ₹6,000 for 4 people. What counts as your spending?**
1. ₹1,500, with ₹4,500 owed to you (recommended)
2. ₹6,000 now, reduced as friends repay

Answer: Option 1.

**G2. A friend pays and you owe a share. When does it count?**
1. Immediately (recommended)
2. Only when you pay them back

Answer: Option 1.

**G3. Should settling simplify across the group?**
1. Yes, the fewest payments, with an option to turn it off per event (recommended)
2. Always repay the original payer

Answer: Option 1.

**G4. Which split types are needed at launch?**
Recommended: equal, exact amounts and shares. Percentages can wait. Any others, such as itemised bills?
Answer: Equal, exact amounts and shares. Percentages can wait.

**G5. Should a payment join an active event automatically?**
1. Suggest it, and you confirm (recommended)
2. Add automatically during the event's dates
3. Manual only

Answer: Option 1.

**G6. Where do friends come from?**
1. Typed by hand, with optional import from contacts later (recommended)
2. Contacts access from the start, which adds another permission

Answer: Option 1.

**G7. What should happen to existing V1 debts?**
1. Move into friend balances, keeping their reminders (recommended)
2. Keep Debts separate from Events

Answer: Option 1.

**G8. Should the UPI QR be included, given it's untested?**
1. Include it after testing on real apps, and drop it if unreliable (recommended)
2. Leave it out

Also: what UPI address should it use, and should payment be confirmed by the credit SMS or manually?
Answer: Option 1. UPI address still needed from the user.

## Privacy and security

**H1. Should lock-screen notifications show amounts?**
1. Yes by default, with a setting to hide them (recommended)
2. Hidden by default

Answer: Option 1, with the setting.

**H2. Should the app lock be on by default?**
1. Offered during setup, with fingerprint and PIN fallback (recommended)
2. On for everyone
3. Off, only in Settings

Also: what happens if biometrics fail and the PIN is forgotten? Recommended: restore from backup, with no back door.
Answer: On, using the phone's biometric or screen lock, with no separate PIN. Lock-out recovery is the phone's own.

**H3. Should the database be encrypted?**
1. Yes, with a required backup before migrating (recommended)
2. Rely on Android's sandbox as in V1

Answer: Option 1, in 2.2.

**H4. How should automatic backups work?**
Monthly reminder is assumed from V1. Recommended: weekly automatic backups to a folder you choose, keeping the last 8, using a password you set up once. Agree?
Answer: Automatic when the app opens and the last backup is over 7 days old, to a chosen folder, keeping the last 8.

**H5. Should backups always include message text?**
1. Your choice at setup, with text included by default (recommended)
2. Always include
3. Never include

Answer: Option 2, always include.

## Foresight and Ask

**I1. Is rule-based Ask Kaasu acceptable, or do you want an on-device AI model?**
1. Rules first, and test a model later (recommended). Exact answers, small app
2. On-device model from the start. Friendlier, but a larger app, not every phone may support it, and it must never invent numbers

Answer: Option 1.

**I2. What should safe-to-spend set aside?**
Recommended: bills, EMIs, goals and a buffer you choose. What buffer feels right?
Answer:

**I3. What do you want from Goals and EMIs that the prototype lacks?**
Answer:

## Project and process

**J1. Should local `main` be pushed to GitHub?**
It's 7 commits ahead of `origin/main`, on `forked-online/kaas-uh`. That repo is public with no licence (checked 2026-11-07), so a push publishes everything at once, including `docs/agent-context/`. No keystore, `.env` or APK is tracked by filename, but the content hasn't been reviewed for personal details. It also contains the app source and demo data.
Answer: Make the repo private, then push. Approved by the user on 2026-11-07 for the PR stack. On 2026-11-07 `gh`'s active account `vixyz-work` had only READ permission. The account `mrvigneshvt` is also logged in, and its permission wasn't checked.

**J2. Is "Kaasu" the final name?**
The repo is `kaas-uh`, and the app ID `app.kaasu` is hard to change after install. Check for a conflict if this goes public.
Answer: Keep Kaasu and `app.kaasu`, with no name check for now.

**J3. Which languages and formats?**
Recommended: English and ₹ only for now. Do you need Tamil or other languages, or bank SMS in regional languages?
Answer: English and ₹, unless the user's banks send regional SMS.

**J4. Should the next prototype round add the Control Center before implementation?**
1. Yes, including first-run presets, SMS preview, sender control and activity log (recommended)
2. Skip straight to the implementation plan

Answer: Option 1, because the controls are back in scope.

**J5. Who builds it?**
1. A fresh implementation session from a plan file, with this role as reviewer (recommended)
2. The same session throughout

Answer: Option 1.

**J6. Is the V2 look right, or do you want another pass?**
Answer:

**J7. Which licence should the FOSS release use?**
Added after B1's first answer. Only applies if Kaasu is released later. The app ID, name and any demo data become public along with the source, so J1 and J2 need answering before a public push.
1. GPL-3.0, so forks must stay open source (recommended)
2. MIT or Apache-2.0, so forks can be closed source

Answer: Deferred until a public release.

## More features

**K1. Which extra features should join the plan?**
Candidates, with their proposed releases, are in `research/v2-recommended-approach.md`. The user also wants to add their own.
Answer: Candidates 1 to 9, tracked as GitHub issues #1 to #9 on `forked-online/kaas-uh`. Investments from SMS and the year-end report were left out.
