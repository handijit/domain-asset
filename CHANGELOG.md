# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.5.0] - 2026-12-28

### Added

- `identity.code.optional` of an object type: an object without an identity (a device whose serial number is gone) is
  saved. Its `code` is `""`, it matches no other object and `lookup` never finds it. Schema step 3 leaves blank codes out
  of the unique index. A type already installed takes the setting from `define` once; default as before (required).
- `isNoIdentity(text)`: whether a text says there is none (blank, "-", "yok", "seri no yok", "bilinmiyor").

### Changed

- The words for "none" in an optional second identity are saved as none, and `lookup` finds nothing for them.

## [1.4.0] - 2026-12-23

### Fixed

- A plan brought back by an undo is in the lists again, and one whose change is undone has its own next day
  and threshold again: whoever writes a plan rule takes its derived state away (schema step 2, a trigger)
  and the next read works it out.

### Added

- `plans.settle()`: the same for a program whose own SQL reads `asset_plan_state`; call it first.

## [1.3.2] - 2026-12-22

### Changed

- The search index deletes through data's `deleteFromSearchIndex`; the package's own copy of that
  guard and its temporary table are gone.
- Requires @handijitcom/data ^2.15.0.

## [1.3.1] - 2026-12-22

### Changed

- `@handijitcom/app-kit` 8 is accepted beside 7: nothing this package uses changed in it.

## [1.3.0] - 2026-12-22

### Added

- `moveSubject(type, fromId, toId, reason?)`: when two cards become one, moves ownership and
  second persons, occupancy, and the sources of readings, completions and promises inside the
  merge's transaction (`SubjectMover`, `SubjectMove`).

## [1.2.4] - 2026-12-19

### Changed

- Works with `@handijitcom/app-kit` 7 (peer `|| ^7.0.0`): the license-key model (D43) changes only
  a program's start, frame and settings, nothing this package uses.

## [1.2.3] - 2026-12-18

### Changed

- Works with `@handijitcom/app-kit` 6 (peer `|| ^6.0.0`): Back is now the shell's (owner, 18 Dec 2026, S1).

## [1.2.2] - 2026-12-16

### Changed

- Accepts `@handijitcom/app-kit` 5 (peer `^1.0.0 || ^2.0.0 || ^3.0.0 || ^4.0.0 || ^5.0.0`): 5 changes only the program frame
  (D41: Eklentiler in the menu, the sign-in gate), nothing this package uses.

## [1.2.1] - 2026-12-15

### Changed

- Accepts `@handijitcom/app-kit` 4 (peer `^1.0.0 || ^2.0.0 || ^3.0.0 || ^4.0.0`): 4.0 removed only the feature
  switches and the menu limit, which this package never used.

## [1.2.0] - 2026-12-15

### Changed

- Accepts `@handijitcom/app-kit` 3 (peer `^1.0.0 || ^2.0.0 || ^3.0.0`); tests run
  against it. The smoke test installs the peers at the lockfile's versions
  (`@handijitcom/config`'s `handijit-smoke-install`).

## [1.1.0] - 2026-12-15

### Changed

- Accepts the new majors; tests and the smoke test run against ui 4 and app-kit 2. Peers:
  `@handijitcom/app-kit` `^1.0.0 || ^2.0.0`.

## [1.0.1] - 2026-12-12

### Fixed

- The search index made its temporary `asset_rowid_reset` table once and then trusted it: a save undone
  after its words were indexed (a refused save, a hook that threw) took the table with it, and
  every later save failed with "no such table". The table is now made on every index write.

## [1.0.0] - 2026-12-12

First release under the `@handijitcom` scope: previously `@handijit/domain-asset` 0.1.2,
unpublished and used by no program, rebuilt against the service engine's `asset` module. The
three entries are the same (`@handijitcom/domain-asset`, `/sqlite`, `/testing`). An archive build
(with its archive peers) and this one were run side by side on 38,109 random calls of the pure
functions and 60 random worlds on SQLite (4,832 steps); they differ only in the deliberate
changes below.

### Changed

- **Renamed** to `@handijitcom/domain-asset` on `@handijitcom/data` 2.1, `app-kit` 1,
  `domain-custom-field` 1, `recurrence` 1, `date` 1 (the day arithmetic) and `tr` 1.1.
- Refusals use ORTAK §10's codes with the refusal in `details.reason` (`ASSET_REFUSAL_CODES`,
  `assetError`): `FULL` is `BLOCKED`; a type with objects, an object with children and an
  engine's veto are `BLOCKED`; a voided, confirmed or lapsed record is `WRONG_STATUS`.
- One schema step (`ASSET_SCHEMA_SQL`) replaces versions 1 and 2; the full-text index is data's
  `searchIndexTableSql`; the custom value columns are `custom_json` and `custom_search`.
- An update needs the `version` it read (ORTAK §3); without it the save is refused (`INVALID` on
  `version`, `common.versionRequired`). It took the stored version before, which let a stale
  form write over another's change. `PlanPlacement.version` is required.
- Service engine E7 verified: several plan rules per object, a type's default rule set (plan
  presets) and the work order count of the last 24 months (`objects.age`, `workOrderCount`).

### Added

- A plan's own `@handijitcom/recurrence` calendar rule (`PlanInput.rule`, `PlanRule.rule`,
  `PlanStateInput.rule`) instead of a month or day interval, exactly one of the two (service
  engine `asset.plan`: "aralık gün ya da tekrar kuralı"); its next day comes from the package
  (`nextOccurrence`, then `nextAfterCompletion`). The interval has its own columns
  (`interval_unit`, `interval_every`).
- The object status `faulty` (arızalı; service engine `asset.object`: hizmette, arızalı, hurda).
- `ASSET_MODULE` for `engine-kit`'s migration chain, after `customfield`.
- `objects.remove`'s engine veto without a sentence reads "Bu nesne silinemez.".

### Fixed

- An object's plans were listed in binary order of their names ("Yağ" before "Çevre"); they now
  follow the Turkish sort key (`asset_plan_rule.name_sort`, ORTAK §6).

### Removed

- `ASSET_SCHEMA_V1_SQL` and `ASSET_SCHEMA_V2_SQL` (one step), the `program-tools` contract gate
  and its sample database test.
