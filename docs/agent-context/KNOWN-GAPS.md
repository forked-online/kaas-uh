# Known gaps

## Not verified

- **Real phone.** All device testing used an Android 15 `google_apis` emulator. Real bank SMS, OEM Android variants and battery savers are untested in the APK.
- **Restricted settings flow.** The test installed via `adb`, which does not trigger Android's sideload block. The on-screen steps have not been followed on a phone.
- **Release WebView debugging.** `MainActivity` turns it off for non-debuggable builds, but the emulator still exposed a devtools socket on the release APK. Probably emulator-image behavior. Check on a retail phone.
- **Kaasu's own reminders firing at their planned time.** A test notification through the same plugin call was delivered in 45 seconds. Scheduled alarms were confirmed in `dumpsys alarm`, but were not observed firing, and reboot restore was not exercised.
- **Tapping a notification** to open the right screen, especially from a cold start.
- **Completing a share** to Drive, Files or email. Only opening and cancelling the share sheet was tested.

## Reported by the user

- **No control over SMS reading.** Granting permission immediately reads every inbox message from the last 30 days, from all senders, with no preview. Non-payment messages are parsed and dropped, but reach JavaScript memory first. Planned fix: E12 part 1 in `V2-PLAN.md`. The user described it as the entire SMS, so check against what they saw.

## Accepted limits

- Reminders are inexact, so they may arrive up to about an hour after 9am. Exact alarms would send the user to a system settings page.
- SMS is read on app open and every 30 seconds while the app is visible. Nothing runs in the background, so payments are only asked about after opening the app.
- Messages from phone numbers of 10+ digits are ignored as personal. A bank sending from such a number would be missed.
- SMS older than 3 days that first arrives after the last scan is missed. First scan and a restore-by-replace look back 30 days.
- The on-device database is not encrypted, and there is no app lock. It relies on Android's app sandbox, with cloud backup turned off.
- CSV exports stay in the app's private cache until the next app start.
- ₹ uses the phone's system font, because the bundled font subsets do not include it.
- Android 8 and later get the new icon. Android 7 shows the default Capacitor icon.

## Keys

The release keystore and its password are in `~/.kaasu/`, outside the repo. Losing them means future updates cannot install over the app without uninstalling it, which erases its data unless a backup is restored.
