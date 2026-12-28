# @handijitcom/domain-asset

> Formerly `@handijit/domain-asset` 0.1.2 (unpublished); see [Migrating](#migrating-from-handijitdomain-asset).

[![npm version](https://img.shields.io/npm/v/@handijitcom/domain-asset.svg)](https://www.npmjs.com/package/@handijitcom/domain-asset)
[![license](https://img.shields.io/npm/l/@handijitcom/domain-asset.svg)](./LICENSE)

The single-object registry of Han Dijit's desktop programs (the service engine's `asset` module),
in plain TypeScript on `@handijitcom/data`'s contract layer: **object types** with their identity
fields, meter unit and a **versioned custom field schema** (`@handijitcom/domain-custom-field`),
the **object tree** (property, block, flat, room, bed, device, vehicle, stand, court) with branch
scope and capacity, the **ownership history** (owner, tenant, and a second person: the user
driver), the **meter reading ledger** with suspicious readings, **periodic plan rules** (a month
or day interval through `@handijitcom/recurrence`, a meter interval, whichever comes first) with a
**derived plan state** forecast from the last readings, a type's **default rule set** (plan
presets), an object's **age** and work order count, **countable resources**, **occupancy and timed
promises**, and **bulk label codes**.

Its consumers: `engine-service-and-work-order` (Oto Servis vehicles, Teknik Servis devices),
`engine-membership-courses-and-dues` (classrooms, countable resources, flats, beds),
`engine-maintenance` (locations on a floor plan) and `domain-vehicle`.

- **On the data contract (ORTAK §2–§7).** Every table is declared with its class
  (`defineTable`), keyed by UUIDv7, with `version`, ISO 8601 times and soft deletes, written
  through data's record store and journal. Meter readings, plan completions and type revisions
  are ledgers corrected by void rows; the plan state is derived and rebuilt, never synced. Codes
  are unique among live rows by their folded keys, never `COLLATE NOCASE`.
- **Peers only:** `@handijitcom/data`, `@handijitcom/domain-custom-field`,
  `@handijitcom/recurrence`, `@handijitcom/date`, `@handijitcom/tr` and `@handijitcom/app-kit`
  (the one text pattern).
- **Three entries by environment**: `@handijitcom/domain-asset` (pure: ids, model, inputs, closed
  lists, `AssetError`, the sentences, identity keys, the suspicious-reading rule, the meter usage
  and the plan state), `@handijitcom/domain-asset/sqlite` (tables, migration, the service face;
  the connection comes with the host's data context) and `@handijitcom/domain-asset/testing` (the
  pilots' type schemas and an event log).
- **Derived, never stored**: an object's current owner and tenant, its last meter reading and a
  promise's lapse are read from their rows; no counter sits on the object's row.
- **Turkish by default**: every sentence is a default the program replaces with app-kit's text
  pattern (`texts`).
- **100 % coverage** of statements, branches, functions and lines; the SQL runs against a real
  `node:sqlite` database.

## Table of contents

- [Requirements](#requirements)
- [Installation](#installation)
- [Quick start](#quick-start)
- [When to use it](#when-to-use-it)
- [Tables](#tables)
- [API reference](#api-reference)
- [Events](#events)
- [Semantics](#semantics)
- [Errors](#errors)
- [Bundle size](#bundle-size)
- [TypeScript](#typescript)
- [Merged cards](#merged-cards)
- [Contributing](#contributing)
- [Releasing](#releasing)
- [Migrating from @handijit/domain-asset](#migrating-from-handijitdomain-asset)
- [License](#license)

## Requirements

- Node.js 24 or later (the data process's `node:sqlite`, with FTS5).
- Peers: `@handijitcom/data` 2.1, `@handijitcom/domain-custom-field` 1, `@handijitcom/recurrence`
  1, `@handijitcom/date` 1, `@handijitcom/tr` 1.1, `@handijitcom/app-kit` 1.
- The host program's data context (`@handijitcom/data`'s `createDataContext`) after
  `migrateDataTables`, `@handijitcom/domain-custom-field`'s `migrateCustomFieldSchema` and this
  package's `migrateAssetSchema`, and `registerCustomFieldFunctions` on the connection.

## Installation

```sh
npm install @handijitcom/domain-asset @handijitcom/data @handijitcom/domain-custom-field @handijitcom/recurrence @handijitcom/date @handijitcom/tr @handijitcom/app-kit
```

## Quick start

```ts
import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import {
  migrateCustomFieldSchema,
  registerCustomFieldFunctions,
} from "@handijitcom/domain-custom-field/sqlite";
import { isAssetError } from "@handijitcom/domain-asset";
import {
  createAssetService,
  migrateAssetSchema,
} from "@handijitcom/domain-asset/sqlite";

// In a step of the program's migration chain: data's tables, then each package's.
const db = new DatabaseSync(":memory:");
migrateDataTables(db);
migrateCustomFieldSchema(db);
registerCustomFieldFunctions(db);
migrateAssetSchema(db);
const asset = createAssetService(createDataContext(db));

// Oto Servis installs its vehicle type at every start (idempotent).
const arac = asset.objectTypes.define("arac", {
  name: "Araç",
  identity: {
    code: { label: "Plaka", compact: true },
    second: { label: "Şasi no", compact: true, unique: true },
  },
  meterUnit: "km", // 1.500 km a day is the default suspicious limit
  fields: [{ key: "marka", label: "Marka", type: "text" }],
});
const car = asset.objects.save({
  id: null,
  typeId: arac.id,
  code: "34 abc 123", // kept as "34ABC123"
  custom: { marka: "Renault" },
});
asset.meters.post({
  objectId: car,
  at: "2026-08-14T09:00:00.000Z",
  value: 10_000,
});
asset.meters.post({
  objectId: car,
  at: "2026-11-12T06:00:00.000Z",
  value: 13_000,
});
const plan = asset.plans.save({
  id: null,
  objectId: car,
  name: "Periyodik bakım",
  interval: { unit: "month", every: 12 },
  meterEvery: 10_000,
  startOn: "2026-08-14",
  startMeter: 10_000,
});
// 3.000 km in 90 days: 20.000 km on 10 June 2027, before the calendar's 14 August.
asset.plans.get(plan, { today: "2026-11-12" })?.state.dueOn; // "2027-06-10"

try {
  asset.objects.save({ id: null, typeId: arac.id, code: "34ABC123" });
} catch (error) {
  if (isAssetError(error)) error.details.reason; // "invalid": the plate is taken
}
```

## When to use it

Use it for anything that is **one thing with an identity** the program follows over time: a
vehicle, a device, a flat, a room, a bed, a classroom, a court, a stand. Not for goods counted in
a warehouse (`domain-stock`), not for a calendar resource's bookings (`domain-scheduling`
references this package's objects and countable resources and checks their capacity), not for an
asset handed to a person with a slip (`domain-asset-assignment`).

## Tables

Every table starts with `asset_` (ORTAK §2) and is declared in `ASSET_TABLES`
(register them with data's `createTableRegistry` after `DATA_TABLES` and `CUSTOM_FIELD_TABLES`).

| Table                   | Class (ORTAK §2) | Synced | What it holds                                                                                                                                                             |
| ----------------------- | ---------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `asset_type`            | main             | yes    | An object type: identity fields (JSON), meter unit, suspicious-reading limits, current field schema revision                                                              |
| `asset_type_revision`   | ledger           | yes    | One revision of a type's field schema: the fields (JSON) and their SHA-256                                                                                                |
| `asset_object`          | main             | yes    | An object in the tree: type, parent, code, second code, name, status, branch, capacity, place, label code, custom values, day in service, meter factor, floor plan region |
| `asset_search_row`      | auxiliary        | no     | The object's integer key in the full-text index                                                                                                                           |
| `asset_object_fts`      | auxiliary (FTS5) | no     | The contentless full-text index of the objects' folded words                                                                                                              |
| `asset_ownership`       | main             | yes    | Owner or tenant from one day to another, and the second person (user driver, contact)                                                                                     |
| `asset_meter_reading`   | ledger           | yes    | Readings with their flag, and the void and confirm rows; bond columns `voided_by`, `confirmed_by`                                                                         |
| `asset_plan_preset`     | main             | yes    | A type's default plan rule (control, refill, test): interval, meter step, reminder days, suggestion mark, as-of day                                                       |
| `asset_plan_rule`       | main             | yes    | A plan: a month or day interval or its own calendar rule (`@handijitcom/recurrence` JSON), the meter step, start day and reading, reminder days, preset                   |
| `asset_plan_completion` | ledger           | yes    | Each time a plan's work was done, and the void rows; bond column `voided_by`                                                                                              |
| `asset_plan_state`      | derived          | no     | Each plan's last completion, next day and threshold, forecast, due and reminder day                                                                                       |
| `asset_countable`       | main             | yes    | A countable resource: kind, code, count, count out of service, people one takes                                                                                           |
| `asset_occupancy`       | main             | yes    | A stay or a timed promise (held until `expires_at`), the application it was given for, when a lapsed one was released                                                     |
| `asset_schema`          | auxiliary        | no     | The tables' version (`migrateAssetSchema`)                                                                                                                                |

The objects' custom values sit in `asset_object.custom_json` and `custom_search`
(`@handijitcom/domain-custom-field`'s host columns); the fields of a type live in its definition
table with the scope `asset.type:<typeId>`. A plan's name has its Turkish sort key beside it
(`asset_plan_rule.name_sort`, ORTAK §6).

Specification names and code names:

| Specification (service engine §4, Kurs §4.2)                               | Code                                                                                     |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `nesne_turu.kod`, `ad`, `kimlik_alani_adi`, `alan_semasi`, `sayac_birimi`  | `asset_type.code`, `name`, `identity`, the type's custom fields, `meter_unit`            |
| `nesne.tur_id`, `ust_nesne_id`, `kimlik_no`, `ikinci_kimlik_no`            | `asset_object.type_id`, `parent_id`, `code`, `second_code`                               |
| `nesne.durum`, `etiket_kodu`, `konum_notu`, `lokasyon_id`, özel alanlar    | `status`, `label_code`, `note`, `place_type` + `place_id`, `custom_json`                 |
| `birim.kapasite`, `birim` şube                                             | `asset_object.capacity`, `branch_id`                                                     |
| `nesne_sahiplik.nesne_id`, `hesap_id`, `baslangic`, `bitis`                | `asset_ownership.object_id`, `party_type` + `party_id`, `from_date`, `to_date`           |
| kullanıcı sürücü (Oto Servis §3.1)                                         | `asset_ownership.second_type` + `second_id`, `second_role = 'user'`                      |
| `sayac_okuma.nesne_id`, `tarih`, `deger`, `kaynak_is_emri_id`, `supheli`   | `asset_meter_reading.object_id`, `read_at`, `value`, `source_type` + `source_id`, `flag` |
| plan kuralı: aralık gün ya da tekrar kuralı, aralık sayaç, hatırlatma günü | `interval_unit` + `interval_every` or `calendar_rule`, `meter_every`, `reminder_days`    |
| son bakım, tahmini sonraki tarih, hatırlatma durumu                        | `asset_plan_state.last_done_on`, `due_on`, `remind_on` (derived)                         |
| `sayilabilir_kaynak.birim_id`, `tur`, `adet`, `kullanim_disi_adet`         | `asset_countable.object_id`, `kind`, `count`, `out_of_service`                           |
| süreli söz (Yurt: yatak "söz verildi")                                     | `asset_occupancy.kind = 'promise'`, `expires_at`                                         |
| söz verilen başvuru, süresi dolan sözün serbest bırakılması (G11)          | `asset_occupancy.source_type` + `source_id`, `closed_at`                                 |
| kurulum tarihi, montaj yılı (yaş)                                          | `asset_object.in_service_on`                                                             |
| sayaç çarpanı (`Qty4`)                                                     | `asset_object.meter_factor`                                                              |
| plan konumu (kat planı görsel bölgesi, G11)                                | `asset_object.plan_region`                                                               |
| plan kuralı ön ayarı (`planDefaults`, E7)                                  | `asset_plan_preset`, `asset_plan_rule.preset_id`                                         |

## API reference

### Pure (`@handijitcom/domain-asset`)

| Export                                                                                                                                                                                                                                                                                                                        | What it does                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `normalizeIdentity(value, compact)`, `identityKey(value)`, `isNoIdentity(text)`, `lookupKeys(text)`                                                                                                                                                                                                                           | An identity as stored (compact: no spaces, Turkish upper case), its folded key, the keys a typed text is found by.      |
| `judgeReading(input)`                                                                                                                                                                                                                                                                                                         | `backward`, `ahead`, `fast` or null for a reading against its trusted neighbours and the type's limits (`BigInt`).      |
| `meterUsage(readings)`                                                                                                                                                                                                                                                                                                        | The usage of the last three trusted readings (at least two, 14 days apart) as `{ delta, days }`, or null.               |
| `planStateOf(input)`, `planStatusOf(state, active, today)`, `calendarRule(interval, start)`                                                                                                                                                                                                                                   | A plan's derived state; where it stands on a day; the interval as a `@handijitcom/recurrence` rule.                     |
| `AssetError`, `assetError`, `isAssetError`, `reviveAssetError`, `invalidFields`, `ASSET_REFUSAL_CODES`                                                                                                                                                                                                                        | The refusal (ORTAK §10 codes, `details.reason`), a `ServiceError`.                                                      |
| `ASSET_TEXTS`, `mergeAssetTexts(overrides)`                                                                                                                                                                                                                                                                                   | Every sentence, Turkish; a program's words over them.                                                                   |
| `addMonths(day, n)`, `fullMonthsBetween(from, to)`, `ageOn(inServiceOn, on)`, `monthsWindow(on, months)`                                                                                                                                                                                                                      | Month arithmetic (the month's last day when shorter), an age in full years, months and days, the last N months' window. |
| `isPlanRegion(value)`                                                                                                                                                                                                                                                                                                         | Whether a value is a floor plan region: 3 to 64 corners from 0 to `PLAN_SCALE` (10 000).                                |
| `METER_UNITS`, `OBJECT_STATUSES`, `OWNERSHIP_ROLES`, `SECOND_ROLES`, `OCCUPANCY_KINDS`, `PLAN_STATUSES`, `READING_FLAGS`, `TYPE_SOURCES`, `LIMITS`, `FORECAST`, `DEFAULT_MAX_DAILY_KM`, `DEFAULT_REMINDER_DAYS`, `DEFAULT_PARTY_TYPE`, `OBJECT_ENTITY`, `TYPE_ENTITY`, `METER_FACTOR_ONE`, `PLAN_SCALE`, `DEFAULT_AGE_MONTHS` | The closed lists, limits and defaults.                                                                                  |

### SQLite (`@handijitcom/domain-asset/sqlite`)

`createAssetService(context, { onEvent, texts, timeZone, customFields, workOrderCount })`
answers (`workOrderCount({ objectId, from, to })` is the program's outbound port for an object's
work order count, which `objects.age` asks):

| Part          | Methods                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `objectTypes` | `define(code, schema)` (install, idempotent), `save(input)`, `get`, `getByCode`, `list`, `remove(id, version)`, `fields(id)`, `revise(id)`, `revisions(id)`                                                                                                                                                                                                                                                                                                                                                           |
| `objects`     | `save(input)`, `get(id)` (with type, path, owner, tenant, last reading, fields), `list({ typeIds, parentId, branchIds, statuses, placeIds, inServiceBefore, query, limit, offset })`, `lookup(code)`, `tree({ rootId, branchIds })`, `move`, `remove`, `assignLabels(ids, { prefix, width, overwrite })`, `placeOnPlan([{ id, version, region }])`, `age(id, { on, months })`, `search`, `rebuildSearch`                                                                                                              |
| `ownership`   | `save(input)`, `close(id, version, toDate)`, `remove`, `get`, `history(objectId, { role })`, `current(objectId, { on })`, `byParty(partyId, { on })`                                                                                                                                                                                                                                                                                                                                                                  |
| `meters`      | `post({ objectId, at, value, source, note })`, `void(id, reason)`, `confirm(id, note)`, `get`, `history(objectId, { limit })`, `last(objectId)`, `consumption(objectIds, { from, to })`                                                                                                                                                                                                                                                                                                                               |
| `plans`       | `save(input)`, `remove`, `get(id, { today })`, `list(objectId, { today })`, `complete({ ruleId, doneOn, meter, source })`, `voidCompletion(id, reason)`, `completions(ruleId)`, `due({ on, withinDays, objectIds, branchIds, kinds })`, `rebuild(objectIds?)`, `settle()` (before SQL of your own over `asset_plan_state`), `definePreset(typeId, code, schema)` (install, idempotent), `savePreset(input)`, `getPreset`, `presets(typeId)`, `removePreset`, `applyPresets(objectId, { codes, startOn, startMeter })` |
| `countable`   | `save(input)`, `get`, `list({ objectId, kind, branchIds })`, `remove`, `availability(id)`                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `occupancy`   | `occupy(input)`, `promise({ …, expiresAt, source })`, `convert(id, version, { occupant, occupantName, fromDate })`, `end(id, version, toDate)`, `cancel`, `get`, `list(objectId, { on })`, `status(objectId, { on })`, `statuses(objectIds, { on })`, `byOccupant(occupantId)`, `bySource(sourceId)`, `expired({ at, objectIds })`, `releaseExpired({ at })`                                                                                                                                                          |

Also: `migrateAssetSchema(db, { transaction })`, `assetSchemaVersion(db)`, `ASSET_TABLES`,
`ASSET_SCHEMA_STEPS`, `ASSET_SCHEMA_SQL`, `ASSET_SCHEMA_VERSION`, `ASSET_MODULE` (for an engine's
migration chain, after `customfield`), `typeScope(typeId)`.

### Testing (`@handijitcom/domain-asset/testing`)

`vehicleTypeSchema(overrides)`, `classroomTypeSchema(overrides)` and `createEventLog()` (records
every event, refuses the ones a test names).

## Events

`onEvent` is told inside each write's transaction (an engine's `@handijitcom/engine-kit` hooks):
`asset.type.saved`, `asset.object.saved`, `asset.object.removing` (with `refuse`: a work order
package refuses an object with open work orders), `asset.object.removed`,
`asset.ownership.saved`, `asset.meter.posted`, `asset.meter.voided`, `asset.plan.completed`,
`asset.occupancy.saved`, `asset.occupancy.released` (a lapsed promise released, with its object's
type: the membership engine's `units.hold.expire` opens the queue for that unit type).

## Semantics

- **Changes.** A save of a stored record (object, ownership row, plan, countable resource, user
  type) keeps every field the input leaves out (`undefined`) and clears one given as `null`, so a
  rename never moves an object out of its parent or branch. An update needs the `version` it read
  (ORTAK §3): without it the save is refused (`INVALID` on `version`, `common.versionRequired`),
  with an old one data refuses it (`VERSION_CONFLICT`).
- **Identity.** A type's `code` identity is required and unique within the type among live
  objects. With `identity.code.optional` an object may have none (a device whose serial number
  cannot be read): blank, "-", "yok" or "bilinmiyor" (`isNoIdentity`) is saved as `""`, and such
  objects never match each other. Its second identity is optional, required or unique as the type says. A `compact`
  identity is kept without spaces and in Turkish upper case (`34 abc 123` → `34ABC123`; ORTAK
  §6). `lookup` and the search's exact part try the typed text with and without
  spaces, against the code, the second code and the label code.
- **Search.** An exact code first, then FTS5 with each word a word's beginning, Turkish letters
  folded (ORTAK §6), over the code, second code, name, label code and the searchable
  custom values. `rebuildSearch` after a sync.
- **Branch scope.** `branchIds` (an `access` session's scope values): the objects of those
  branches and those of no branch; absent or null for every object.
- **Field schema revisions.** Each type has revision 1 from its creation; a change of its active
  fields (key, label, type, hint, required, settings) takes the next revision, at `define`, at
  `save`, at `revise` and before an object is saved; an object keeps the revision it was saved
  with (`fieldRevision`). `custom` absent on a save keeps the stored values; given, it is the full
  set a form shows.
- **Ownership.** A new open row of a role closes that role's open row which began before it on
  the day before (a transfer); every other overlap within a role is refused. An owner and a
  tenant may hold an object at once. Current holders are derived for a day.
- **Meter readings.** A reading is judged against the last trusted reading at or before it and
  the first after it: below it `backward`, above the next one `ahead`, more than the type's daily
  limit per elapsed day (at least one day; 1.500 km by default for a `km` meter) or more than
  `averageFactor` times the usage of the last readings `fast`. A flagged reading does not count
  until confirmed; a voided one never counts. A source (`workorder.work_order`) posts once.
- **Plans.** A plan's calendar is either a month or day `interval` or its own
  `@handijitcom/recurrence` calendar `rule` (`CalendarRule`: weekly on given weekdays, yearly on a
  day, …), never both; with a rule the rule's `start` is the plan's start day. An interval counts
  from the last completion, or from the start day before the first one. A rule falls on its first
  occurrence before any completion, then on the package's `nextAfterCompletion`: strictly after
  the completion day, a weekly rule keeps its weekdays, a monthly or yearly one counts from the
  completion; an ended rule gives no day. A plan bound to a contract's scope line (service engine
  `asset.plan`: "nesne ya da sözleşme kapsamı") is not supported yet: the contract module comes in
  wave 2; a plan belongs to an object. The meter threshold is the last
  completion's meter (else the last reading on its day, else the start reading) plus the step.
  The forecast takes the last three trusted readings (at least two, at least 14 days apart):
  `forecastOn = last reading's day + ⌊(threshold − last value) × days ÷ delta⌋`; due is the earlier
  of the calendar day and the forecast (whichever first). Status on a day: `overdue` after the
  due day, `due` on it or once the meter reached the threshold, `upcoming` from the reminder day,
  `ok` before, `inactive` when switched off.
- **Countable resources.** `availability` gives `count − outOfService` and that times the people
  one takes; `domain-scheduling` checks a session's count against it.
- **Occupancy.** An object without a capacity holds one. A stay or a promise is refused (`BLOCKED`)
  when the most rows at once in its range would pass the capacity; a promise counts until it
  lapses (`expires_at`, at most a year ahead) and then frees the object without a write.
  `releaseExpired` marks the lapsed ones released (`closedAt`) once and tells each with its type;
  `expired` lists the ones not released yet. A promise's `source` (the application) stays when
  `convert` turns it into the enrolment's stay. `statuses` answers a grid of objects in one read,
  with the earliest last day among the rows that count (a stay ending soon).
- **Plan presets (service engine E7).** A type's presets are its default rule set (the sector's `planDefaults`, marked
  `suggested` and dated `asOf`); `definePreset` installs one once and leaves a changed one as it
  is; `applyPresets` gives an object a rule from each preset it has none from (a removed rule
  comes back). An object takes any number of rules (control, refill, test), each with its own
  state; `due({ kinds })` filters by kind of work.
- **Age (E7).** `objects.age` counts full months from `inServiceOn` (29 February to 28 February of the
  next year is a year) and asks the program's `workOrderCount` port for the work orders of the
  last 24 months, both ends included (12 November 2026: from 13 November 2024).
- **Meter consumption.** Over company days `from`–`to`: the opening reading is the last trusted
  one before `from` (else the period's first), the closing one the last trusted one on or before
  `to`, so a period's closing reading opens the next and back-to-back periods add up to the whole
  range, with no reading left out or counted twice; `consumption = (last − first) × meterFactor` in `Qty4` of the meter's unit, exact
  (`BigInt`), refused (`CONFLICT`) beyond the safe integer range; a confirmed reading below the one
  before it (a replaced meter) makes a negative use.
- **Floor plan regions.** `planRegion` is a polygon on the parent's plan image in `PLAN_SCALE`
  units (10 000 = the full width or height), so it stays put whatever size the image is drawn at;
  `placeOnPlan` writes a whole plan's regions in one transaction.

## Errors

A refused write throws `AssetError` (`@handijitcom/data`'s `ServiceError`) with an ORTAK §10 code,
the fields to correct and `details.reason`: `invalid` for a form's issues, else the refusal's
sentence in the texts (`ASSET_REFUSAL_CODES`):

| Code           | Reasons                                                                                                                                               |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `INVALID`      | `invalid`, `common.versionRequired`, `types.fieldsRefused`, `objects.typeRequired`, `objects.parentMissing`, `objects.cycle`, `objects.labelBatch`, … |
| `NOT_FOUND`    | `types.notFound`, `objects.notFound`, `ownership.notFound`, `meters.notFound`, `plans.notFound`, …                                                    |
| `CONFLICT`     | `ownership.overlap`, `meters.consumptionTooLarge`                                                                                                     |
| `WRONG_STATUS` | `meters.alreadyVoided`, `meters.notFlagged`, `meters.alreadyConfirmed`, `plans.alreadyVoided`, `occupancy.notPromise`, `occupancy.expired`            |
| `BLOCKED`      | `types.inUse`, `objects.hasChildren`, `objects.removeRefused` (an engine's veto, with its sentence), `occupancy.full`                                 |

A stale `version` throws data's `VERSION_CONFLICT`.

## Bundle size

`npm run size` measures each entry (gzip budgets: pure 9,3 kB, sqlite 28 kB, testing 1 kB).

## TypeScript

Types ship with every entry (`.d.ts` for CommonJS, `.d.mts` for ES modules). Ids are branded
strings (`ObjectId`, `AssetTypeId`, …) so one cannot be passed for another.

## Merged cards

When two cards become one, `moveSubject(type, fromId, toId, reason?)` moves ownership and second
persons, occupancy, and the sources of readings, completions and promises. Call it from
domain-party's hooks, inside the merge's transaction; a merge refused later takes everything back.

```ts
const party = createPartyStore(data, {
  onContactMerge: (from, to) => {
    asset.moveSubject("party.contact", from, to);
  },
  onAccountMerge: (from, to) => {
    asset.moveSubject("party.account", from, to);
  },
});
```

It answers `{ moved, merged }`; each moved row is journaled and keeps its version.

## Contributing

`npm run verify` runs lint, the architecture rules, type checks, the tests with coverage, the
build and its checks, the size budget, the package lint and the tarball smoke test.

## Releasing

`publish.yml` releases a new version from `master` with its CHANGELOG section.

## Migrating from @handijit/domain-asset

- The package is `@handijitcom/domain-asset`; its peers are the `@handijitcom` packages above.
- One schema step (`ASSET_SCHEMA_SQL`) replaces versions 1 and 2; there is no data to carry over
  (0.1.2 was never published).
- The custom value columns are `custom_json` and `custom_search` (were `ozel`, `ozel_search`).
- Refusals use ORTAK §10's codes with `details.reason`: `FULL` is `BLOCKED`; a removal blocked
  by children, objects or an engine is `BLOCKED`; a voided, confirmed or lapsed record is
  `WRONG_STATUS`.
- An object may be `faulty` (arızalı) besides `active`, `inactive` and `retired`.
- An object's plans are listed in Turkish order of their names (`name_sort`).
- Old → new: an update without `version` took the stored one; it is now refused (`INVALID` on
  `version`), so pass the version the form read (`placeOnPlan` too).
- Old → new: a plan's interval sat in `calendar_rule`; it is `interval_unit` + `interval_every`,
  and `calendar_rule` holds a plan's own recurrence rule (`PlanInput.rule`, `PlanRule.rule`).

## License

MIT
