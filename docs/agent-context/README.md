# Kaasu agent context

Offline Android budget tracker built with React and Capacitor. The original V2 stack (#10 to #19) is merged. Migration safety, People, and Groups/Events are in open PRs #20–#22; shared expenses, settlements, SMS review, and group summaries are complete locally on `feature/shared-expenses`, ready for PR review.

## Resume here

1. Read `RULES.md`, then `STATUS.md` for current state.
2. Read the 1.2.0 release status and phone checklist in `STATUS.md`. Review the working tree before continuing.
3. Phone targeting and installation require the user's approval. After phone feedback, continue with `V2-QUESTIONS.md`, issues #8 and #9, and `V2-PLAN.md`.

## Files

- `RULES.md`: project rules, including phone safety and testing without an emulator
- `STATUS.md`: state, decisions and ledger
- `KNOWN-GAPS.md`: V1 limits and unverified points
- `PLAN.md`: V1 milestones, all built
- `MIGRATION-SAFETY-PLAN.md`: local copies before migration and Replace, update report, import conflicts
- `EVENTS-GROUPS-PLAN.md`: confirmed People, Groups, Events, shared expenses, settlements, SMS review, and group summary plan
- `ISSUES-STACK-PLAN.md`: stacked PR plan for E12 part 1 and issues #1 to #9, in progress
- `blockers/github-push-denied.md`: an earlier push denial, and what to do if it returns
- `V2-PLAN.md`: V2 epics, E0 to E12
- `V2-QUESTIONS.md`: open questions for the user
- `research/v2-control-brainstorm.md`: control options and trade-offs
- `research/v2-recommended-approach.md`: approved one-user approach and extra feature candidates
- GitHub issues #1 to #9 on `forked-online/kaas-uh`: chosen extra features

## Pages

Private to the user, published with `superset pages publish`.

- V2 plan: https://app.superset.sh/page/kaasu-v2-plan-q2gckz, from `prototype/kaasu-v2-overview.html`
- V2 prototype: https://app.superset.sh/page/kaasu-v2-prototype-zy2cwl, from `prototype/kaasu-v2-prototype.html`
- V1 prototype: https://app.superset.sh/page/kaasu-budget-tracker-prototype-7j2wow, from `prototype/kaasu-prototype.html`

## Branches

- `main`: V1, local only and ahead of `origin/main`
- `feature/v2-planning`: V2 plan and prototypes
- `feature/v2-control-center`: current, adds the control work and questions

## Outside the repo

- Release keystore: `~/.kaasu/`. Back it up, and never commit or print it.
- Release APKs: `kaasu-1.0.0.apk`, `kaasu-1.1.0.apk`, and `kaasu-1.2.0.apk` in the repo root, ignored by git.
- Android emulator: retired, and AVD `kaasu35` deleted. See `RULES.md`.
- Phone: set `ANDROID_SERIAL` when more than one device is attached.
