# Issues #1 to #9: stacked PR plan

Status: approved by the user on 2026-11-07. Being implemented autonomously on local branches while the user is away. Progress is in the `STATUS.md` ledger. If a push is denied, see `blockers/github-push-denied.md`.

The user asked for all nine issues to be implemented, each reviewed by a Sonnet agent, as stacked PRs they can review, approve and release together. This replaces `V2-PLAN.md`'s order and the week of phone use between releases for these issues only. E0 to E12 stay in `V2-PLAN.md`.

## Decisions

Made by the user on 2026-11-07:

1. **Publishing.** Make `forked-online/kaas-uh` private, then push local `main` as the stack's base.
2. **Reduced scope.** Accepted, as listed below.
3. **Fixtures.** Use invented SMS. Real formats stay unverified until masked samples are supplied.
4. **E12 part 1.** Added to the stack, right after storage migrations.

## Stack

Each PR targets the one above it. Merge from the top of this table down, and retarget the next PR after each merge.

| PR | Branch | Scope | Base |
|---|---|---|---|
| 0 | `feature/v2-control-center` | Planning docs, rules, deletion of the device test | `main` |
| 1 | `feature/storage-migrations` | Schema version, migration runner, backup v2 that still opens v1 | PR 0 |
| 2 | `feature/sms-consent` | E12 part 1: nothing read before consent, sender approval, native filtering, preview, triage, counts-only log, pause, delete stored messages | PR 1 |
| 3 | `feature/refund-matching` | #2 | PR 2 |
| 4 | `feature/cash-wallet` | #3 | PR 3 |
| 5 | `feature/payee-pages` | #4 | PR 4 |
| 6 | `feature/bills-from-sms` | #1 | PR 5 |
| 7 | `feature/quick-add` | #5 | PR 6 |
| 8 | `feature/calendar-view` | #6 | PR 7 |
| 9 | `feature/subscription-watch` | #7 | PR 8 |
| 10 | `feature/salary-day-plan` | #8 | PR 9 |
| 11 | `feature/receipts-warranties` | #9 | PR 10 |

PR 1 isn't an issue, but every issue adds stored data. `rowsToState` in `src/store/persist.ts` lists its collections by hand, `BackupData` in `src/domain/backup.ts` lists them again, and backups reject anything except `v: 1`. A new collection silently misses backups unless this is fixed first.

## Skipped for now

The user asked on 2026-11-07 to skip PR 10 (`feature/salary-day-plan`, #8) and PR 11 (`feature/receipts-warranties`, #9) for now. Both issues stay open. The stack ends at PR 9, `feature/subscription-watch`, and the APK is built from there.

## Reduced scope

Prerequisites from `V2-PLAN.md` that won't exist yet:

| Issue | Missing | Proposed for now | Left for later |
|---|---|---|---|
| #3 Cash wallet | E4 Accounts | A standalone cash balance | Bank balance changes, folding cash into E4 |
| #8 Salary-day plan | E6 Foresight, E8 Goals | Pre-fill bills and subscriptions, with hand-entered goal, EMI and buffer lines | Feeding safe-to-spend, linking real goals and EMIs |
| #6 Calendar view | Month start day | Calendar months | Following the start day |
| #7 Subscription watch | E6 Foresight | Detector in `src/domain`, for Foresight to reuse later | Nothing |
| #9 Receipts | Decision on backups | Backups exclude attachments and say so, because of the 50 MB limit in `backup.ts` | A choice to include them |

Each PR lists its reductions under Known Gaps, and leaves its issue open if its "done when" isn't fully met.

## Each PR

1. Branch from the PR below it.
2. Write a failing test and see it fail for the right reason.
3. Make the smallest change that passes, then run `pnpm typecheck && pnpm test`.
4. For screen changes, exercise the flow in the browser with `pnpm dev`.
5. Run `pnpm apk` only when native code or config changes, then `cd android && ./gradlew --stop`.
6. Run the hostile-input pass on the diff.
7. Run a Sonnet review agent on that PR's diff only. Fix confirmed findings, then re-run the checks. A fix gets the same review.
8. Commit with Conventional Commits. Write the PR body with the machine-wide template to `.git/pr-bodies/<branch name with / replaced by ->.md`. Then push and open the PR. If that's denied, follow `blockers/github-push-denied.md`.
9. Include in the PR: the Sonnet findings and their outcomes, the phone checklist, and "Closes #n" only if "done when" is fully met.
10. Add a ledger line to `STATUS.md`.

## Release

1. The user reviews and merges from the bottom of the stack upward.
2. Build one release APK from merged `main`.
3. The user makes a backup, installs with `adb install -r`, and runs the combined phone checklist.

`versionCode` must increase for the release. Nothing counts as working on a real device until the checklist passes.

## End of run

The user's instructions on 2026-11-07, given before going to sleep:

1. Finish every PR in the stack, pushed and open.
2. Don't merge. The user tests, reviews and merges.
3. From the top of the stack, which includes every PR, build the signed release APK, with `versionCode` raised, and leave it in the repo root for the user. Report its path, size and SHA-256. Stop the Gradle daemon afterwards.
4. Write the final report and combined phone checklist to `docs/agent-context/STATUS.md`, committed and pushed, so it can be read after the machine is off.
5. Only when all of that is finished, shut the computer down. The user asked for this explicitly, because it otherwise runs 24/7. The shutdown is the last action.

Implementation runs in OpenCode through Orca, on `opencode-go/deepseek-v4.1-flash` at max reasoning, as the user asked on 2026-11-07 after the OpenAI limit stopped `gpt-6.1-terra`. Check that the worker's screen shows `max`. The orchestrator reviews each PR itself. Sonnet reviewed PRs 1 to 6 up to that point. If the stack can't be finished, record the blocker, and still push what is complete. Then shut down only if nothing further can progress without the user.

## GitHub mechanics

- `vixyz-work` is `gh`'s active account, and has read access only. `mrvigneshvt` has admin. Pass the `mrvigneshvt` token per command, so the active account doesn't change.
- GitHub doesn't let an author formally approve their own PR. If PRs are opened as `mrvigneshvt`, reviewing from that account means comments and merging, without an approval. `main` isn't protected, so merging still works.
- Before any push, re-run the sensitive-content scan. On 2026-11-07, a pattern scan for personal email, home paths, signing passwords and token prefixes found nothing. That was not a full manual review.
