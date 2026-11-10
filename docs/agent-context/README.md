# Kaasu agent context

Offline Android budget tracker built with React and Capacitor. V1 is built and tested on an emulator. V2 has an approved approach and release order, with the first stack open as PRs #10 to #19.

## Resume here

1. Read `RULES.md`, then `STATUS.md` for current state.
2. The stack in `ISSUES-STACK-PLAN.md` is open as PRs #10 to #19. The user runs the phone checklist in `STATUS.md`, reviews and merges.
3. Remaining items in `V2-QUESTIONS.md`, issues #8 and #9, and the rest of `V2-PLAN.md` come after that.

## Files

- `RULES.md`: project rules, including phone safety and testing without an emulator
- `STATUS.md`: state, decisions and ledger
- `KNOWN-GAPS.md`: V1 limits and unverified points
- `PLAN.md`: V1 milestones, all built
- `MIGRATION-SAFETY-PLAN.md`: PR 0 before People: copy before change, update report, import contradictions. Decided, awaiting go-ahead
- `EVENTS-GROUPS-PLAN.md`: people, groups and events plan, confirmed, awaiting go-ahead for PR 1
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
- Release APKs: `kaasu-1.0.0.apk` and `kaasu-1.1.0.apk` in the repo root, ignored by git.
- Android emulator: retired, and AVD `kaasu35` deleted. See `RULES.md`.
- Phone: set `ANDROID_SERIAL` when more than one device is attached.
