# Kaasu implementation plan

Offline Android budget tracker: React + TypeScript in Capacitor 8, installed as a directly sideloaded APK.
Behavior and visual reference: `prototype/kaasu-prototype.html`. Decisions and open questions: `STATUS.md`.

## Rules

- TDD for domain logic: failing test first, then the minimal fix, then the full suite.
- Keep domain code in `src/domain/` with no React or Capacitor imports.
- Never log or transmit SMS content. The manifest must not declare `INTERNET`.
- Treat SMS text and imported files as hostile input.

## Verify

`pnpm typecheck && pnpm test && pnpm build`, then `pnpm apk` for a debug APK.
UI and native changes also need a run on a real phone.

## Milestones

1. **SMS proof on a real phone**
   - Port the parser with tests.
   - Local `SmsInbox` plugin: permission, read inbox since a timestamp, open app settings.
   - Diagnostic screen showing parser results, kept on the device.
   - Exit: on the user's phone, the app reads real messages and the parser results look right, including the Android 15+ restricted settings step.
2. **Domain and storage**
   - Port dedupe, transactions, subscriptions, debts, rules and budgets, using UUIDs.
   - Choose storage, proposed `@capacitor-community/sqlite`. Ask before adding it.
   - Scan on open using a stored high-water mark, without re-queuing seen messages.
3. **Screens**
   - Port every prototype screen and the dark design to React.
4. **Reminders**
   - `@capacitor/local-notifications` for debt asks, subscriptions and a monthly backup nudge.
   - Also check due items on every app open, because exact alarms can be disabled.
5. **Export and import**
   - Port encrypted backup, preview, merge and replace, and CSV.
   - Use the Android file picker and share or save flow. Choose plugins on a device.
6. **Release APK**
   - Signed release build. Keystore stays outside the repo.
   - Audit merged manifest permissions. Test airplane mode and upgrade-in-place.

## Open items

- Encrypt the on-device database? App lock?
- Backup nudge is assumed monthly. The user said "looks good" to the proposal but did not answer it directly.
