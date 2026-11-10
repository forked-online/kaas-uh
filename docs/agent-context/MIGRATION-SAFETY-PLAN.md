# Migration safety plan

Status: asked for by the user on 2026-11-09 while using the 1.1.0 APK with real data. All three decisions confirmed. No code written. Waiting for the user's go-ahead to start. This is "PR 0" and goes before PR 1 in `EVENTS-GROUPS-PLAN.md`, because People adds the next real data migration (schema 7) on top of one that hasn't run on the user's phone.

Rules: `RULES.md`. Storage layer being built on: `src/domain/schema.ts`, `src/store/persist.ts` (`loadState`), `src/domain/backup.ts` (`openBackup`, `mergePlan`, `applyMerge`, `applyReplace`).

## What the user asked for

1. A smoother transition when importing a backup, and when the app opens after an update: it should bring the data up to the latest version properly.
2. A way to get back to how things were if something goes wrong, because the data is growing fast.
3. After a newer APK is installed, tell the user about any contradictions from the migration, and sync them properly.

Kaasu has no network permission, so "sync" here means upgrading the stored data on open and merging from a backup file. Nothing syncs between devices.

## Decisions

| # | Decision | State |
|---|---|---|
| 1 | Before any real migration, and before "Replace everything", the app keeps a copy of the user's data inside its own database. The last 3 copies are kept, and one tap restores a copy | Confirmed 2026-11-10 |
| 2 | No automatic backup files. Manual export and the existing backup reminder stay as they are | Confirmed 2026-11-09 |
| 3 | On import, the phone's version wins by default. The user sees the list of differing records and can take the backup's version per record | Confirmed 2026-11-09 |

"Newest edit wins" isn't possible, because records don't store when they were edited. Adding an edited-at field is a possible later change.

## Today (read from the code on 2026-11-09)

- **Opening a newer app:** `loadState` runs the migrations without telling the user. A failed migration or write shows the "could not open your data" screen, and nothing is changed.
- **Importing:** `openBackup` upgrades an older file automatically. `mergePlan` keeps the phone's version and the screen shows only a count of differing records.
- **Backups:** manual, through the share sheet, with a reminder.

## Scope

1. **Copy before change.** A snapshot table in the same SQLite database. Taken before `loadState` applies a real migration (not a stamp-only write) and before `applyReplace`. Keeps the last 3. A restore action in Settings, and on the "could not open your data" screen if it can be reached from there. The web storage used in the browser gets an equivalent so tests and browser checks cover it.
2. **Update report.** After an upgrade, the first open shows what changed: the old and new schema, how many records changed, and the items that need a decision, such as the People merge suggestions. Stored in settings as counts and ids only, with no text from messages, bounded in length, and shown until dismissed. Migrations need a way to report notes without breaking the existing migration tests.
3. **Import contradictions.** `mergePlan` returns the differing records, with a label for each, bounded for display. The import screen lists them. The default stays the phone's version, with a per-record "use the backup's version". Records that cannot be merged at all, such as a refund over its limit or an alias cycle, are listed with the reason.

## Not in scope

Automatic backup files or folders, any cloud or network sync, syncing between two phones, and an edited-at timestamp on records.

## Done when

- A failed migration leaves the stored rows untouched and a snapshot present, and a restore returns exactly the rows from before. Tested with a V1 fixture and a deliberately failing migration.
- The snapshot count never exceeds 3, and a snapshot taken before Replace can restore the pre-Replace data.
- An upgrade produces a report whose counts match what the migration changed.
- An import listing shows every record that differs, the phone's version is kept unless the user chooses otherwise, and choosing the backup's version for one record changes only that record.
- Hostile backups still cannot make a merge refuse the whole import, and the lists have caps checked before allocating.

## Unverified

- Whether a snapshot can be taken in one transaction through the SQLite plugin, for example with `INSERT ... SELECT`. Check before building.
- How much room snapshots take. A few thousand entries is likely small, but this hasn't been measured.
- Whether a restore can run from the fatal screen when loading itself fails.
- Nothing here has run on a phone. The phone checklist for this PR should cover: update over a backup-protected install, a deliberately interrupted update if that can be arranged safely, and an import with a record changed on the phone.
