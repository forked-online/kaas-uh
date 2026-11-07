# Kaasu agent context

Offline Android budget tracker built with React and Capacitor. V1 is built and tested on an emulator. V2 has an approved approach and release order, with extra features tracked as GitHub issues #1 to #9.

## Resume here

1. Read `RULES.md`, then `STATUS.md` for current state.
2. Cover the open items in `V2-QUESTIONS.md`. Record answers there, and update `V2-PLAN.md`.
3. Add the Control Center screens and chosen features to the prototype (J4).
4. Write the 1.1 implementation plan.

Don't write V2 production code until the user approves that plan.

## Files

- `RULES.md`: project rules, including phone safety and testing without an emulator
- `STATUS.md`: state, decisions and ledger
- `KNOWN-GAPS.md`: V1 limits and unverified points
- `PLAN.md`: V1 milestones, all built
- `ISSUES-STACK-PLAN.md`: stacked PR plan for E12 part 1 and issues #1 to #9, in progress
- `blockers/github-push-denied.md`: why the stack is local only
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
- Release APK: `kaasu-1.0.0.apk` in the repo root, ignored by git.
- Android emulator: retired, and AVD `kaasu35` deleted. See `RULES.md`.
- Phone: set `ANDROID_SERIAL` when more than one device is attached.
