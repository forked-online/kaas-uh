# Kaasu agent context

Offline Android budget tracker built with React and Capacitor. V1 is built and tested on an emulator. V2 is at the proposal stage.

## Resume here

1. Read `STATUS.md` for current state.
2. Go through `V2-QUESTIONS.md` with the user, starting with "Answer these first".
3. Record answers there, and update `V2-PLAN.md`.
4. After approval, add the Control Center screens to the prototype if the user wants them (J4), then write the implementation plan.

Don't write V2 production code until the user approves.

## Files

- `STATUS.md`: state, decisions and ledger
- `KNOWN-GAPS.md`: V1 limits and unverified points
- `PLAN.md`: V1 milestones, all built
- `V2-PLAN.md`: V2 epics, E0 to E12
- `V2-QUESTIONS.md`: open questions for the user
- `research/v2-control-brainstorm.md`: control options and trade-offs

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
- Android emulator: AVD `kaasu35`. Set `ANDROID_SERIAL=emulator-5554`, because a wireless device may also be attached.
