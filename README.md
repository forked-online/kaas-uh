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

Needs one wiped emulator or test device, with the debug APK installed:

```bash
node scripts/e2e-device.mjs
```

It sends SMS with `adb emu`, so it only works on an emulator.

Agent context: [`docs/agent-context/`](docs/agent-context/STATUS.md).
