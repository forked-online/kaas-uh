# Kaasu

Fully offline Android budget tracker. It reads bank and UPI SMS on the phone and asks what each payment was for. It also tracks subscriptions and money lent to friends, with reminders.

Stack: React, TypeScript and Capacitor 8. Android only.

## Develop

```bash
pnpm install
pnpm dev                       # browser, with sample messages
pnpm typecheck && pnpm test
```

## Build

Needs JDK 21 and the Android SDK, with `sdk.dir` set in `android/local.properties`.

```bash
pnpm apk           # android/app/build/outputs/apk/debug/app-debug.apk
pnpm apk:release   # signed with ~/.kaasu/keystore.properties
```

## Device test

There is no automated device test. See [`docs/agent-context/RULES.md`](docs/agent-context/RULES.md) for how to test.

Agent context: [`docs/agent-context/`](docs/agent-context/STATUS.md).
