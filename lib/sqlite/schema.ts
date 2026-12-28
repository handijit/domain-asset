import { searchIndexTableSql } from "@handijitcom/data/node";
import {
  COMMON_COLUMNS_SQL,
  liveUniqueIndexSql,
  migrateModule,
  moduleSchemaVersion,
  SEARCH_COLUMN_SQL,
} from "@handijitcom/data/sqlite";
import type {
  ModuleStep,
  SqlConnection,
  Transaction,
} from "@handijitcom/data/sqlite";
import { customValueColumnsSql } from "@handijitcom/domain-custom-field";

import { ASSET_TABLES } from "./tables";

/**
 * The module's tables (declared in `ASSET_TABLES`), in one step: the first version.
 *
 * - Every table but the search rows, the derived plan state and the schema version carries the
 *   common columns: a UUIDv7 `id`, `version`, ISO 8601 `created_at` and `updated_at`,
 *   `deleted_at`. Codes are unique among live rows through their folded keys
 *   (`@handijitcom/data`'s `uniqueKey`, `liveUniqueIndexSql`), never `COLLATE NOCASE`: a type's
 *   code, an object's code within its type, a label code, a plan preset's code within its type,
 *   a countable resource's code. A plan's name has its Turkish sort key beside it (`name_sort`,
 *   `@handijitcom/tr`'s `sortKeyTr`).
 * - Meter readings, plan completions and type revisions are ledgers: a row never changes but
 *   for its declared bond columns (`voided_by`, `confirmed_by`), which point at the row that
 *   voided or confirmed it.
 * - Parties, places, sources and occupants are polymorphic references (`<role>_type` +
 *   `<role>_id`, ORTAK §2; `party.account`, `workorder.work_order`): `@handijitcom/domain-party`
 *   and the work order package are not dependencies of this module.
 * - An object's custom values are `@handijitcom/domain-custom-field`'s host columns
 *   (`custom_json`, `custom_search`).
 * - A plan's calendar is a month or day interval (`interval_unit`, `interval_every`) or a
 *   `@handijitcom/recurrence` calendar rule (`calendar_rule`, its JSON), never both.
 * - `asset_plan_state` is derived: rebuilt from the rules, completions and readings, never synced.
 * - `asset_object_fts` is `@handijitcom/data`'s search index table (`searchIndexTableSql`) of each
 *   object's folded words, keyed by `asset_search_row.rowid` (an explicit integer key a `VACUUM`
 *   keeps).
 */
const ASSET_SCHEMA_SQL = `
CREATE TABLE asset_type (
  ${COMMON_COLUMNS_SQL},
  code TEXT NOT NULL,
  code_key TEXT NOT NULL,
  name TEXT NOT NULL,
  identity TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(identity)),
  meter_unit TEXT CHECK (meter_unit IN ('km', 'hour', 'reading')),
  max_daily_increase INTEGER CHECK (max_daily_increase > 0),
  average_factor INTEGER CHECK (average_factor > 0),
  field_revision INTEGER NOT NULL DEFAULT 0 CHECK (field_revision >= 0),
  source TEXT NOT NULL CHECK (source IN ('package', 'user')),
  sort INTEGER NOT NULL DEFAULT 0
);
${liveUniqueIndexSql("asset_type_code_idx", "asset_type", ["code_key"])};

CREATE TABLE asset_type_revision (
  ${COMMON_COLUMNS_SQL},
  type_id TEXT NOT NULL REFERENCES asset_type (id),
  revision INTEGER NOT NULL CHECK (revision >= 1),
  fields TEXT NOT NULL CHECK (json_valid(fields)),
  digest TEXT NOT NULL CHECK (length(digest) = 64)
);
CREATE INDEX asset_type_revision_type_idx ON asset_type_revision (type_id, revision);

CREATE TABLE asset_object (
  ${COMMON_COLUMNS_SQL},
  type_id TEXT NOT NULL REFERENCES asset_type (id),
  parent_id TEXT REFERENCES asset_object (id),
  code TEXT NOT NULL,
  code_key TEXT NOT NULL,
  second_code TEXT,
  second_code_key TEXT,
  name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'faulty', 'inactive', 'retired')),
  branch_id TEXT CHECK (branch_id IS NULL OR length(branch_id) = 36),
  capacity INTEGER CHECK (capacity >= 0),
  place_type TEXT,
  place_id TEXT CHECK (place_id IS NULL OR length(place_id) = 36),
  label_code TEXT,
  label_code_key TEXT,
  note TEXT NOT NULL DEFAULT '',
  field_revision INTEGER NOT NULL DEFAULT 0,
  in_service_on TEXT,
  meter_factor INTEGER CHECK (meter_factor > 0),
  plan_region TEXT CHECK (plan_region IS NULL OR json_valid(plan_region)),
  ${customValueColumnsSql()},
  ${SEARCH_COLUMN_SQL},
  CHECK ((place_type IS NULL) = (place_id IS NULL))
);
${liveUniqueIndexSql("asset_object_code_idx", "asset_object", ["type_id", "code_key"])};
CREATE UNIQUE INDEX asset_object_label_idx ON asset_object (label_code_key) WHERE deleted_at IS NULL AND label_code_key IS NOT NULL;
CREATE INDEX asset_object_code_key_idx ON asset_object (code_key) WHERE deleted_at IS NULL;
CREATE INDEX asset_object_second_idx ON asset_object (second_code_key) WHERE deleted_at IS NULL;
CREATE INDEX asset_object_parent_idx ON asset_object (parent_id, code_key);
CREATE INDEX asset_object_type_idx ON asset_object (type_id, code_key, id) WHERE deleted_at IS NULL;
CREATE INDEX asset_object_branch_idx ON asset_object (branch_id) WHERE deleted_at IS NULL;
CREATE INDEX asset_object_in_service_idx ON asset_object (in_service_on) WHERE deleted_at IS NULL AND in_service_on IS NOT NULL;
CREATE INDEX asset_object_place_idx ON asset_object (place_id) WHERE deleted_at IS NULL AND place_id IS NOT NULL;

CREATE TABLE asset_search_row (
  rowid INTEGER PRIMARY KEY,
  object_id TEXT NOT NULL UNIQUE
);
${searchIndexTableSql("asset_object_fts")};

CREATE TABLE asset_ownership (
  ${COMMON_COLUMNS_SQL},
  object_id TEXT NOT NULL REFERENCES asset_object (id),
  role TEXT NOT NULL CHECK (role IN ('owner', 'tenant')),
  party_type TEXT NOT NULL,
  party_id TEXT NOT NULL CHECK (length(party_id) = 36),
  party_name TEXT NOT NULL DEFAULT '',
  second_type TEXT,
  second_id TEXT CHECK (second_id IS NULL OR length(second_id) = 36),
  second_role TEXT CHECK (second_role IN ('user', 'contact')),
  second_name TEXT NOT NULL DEFAULT '',
  from_date TEXT NOT NULL,
  to_date TEXT,
  note TEXT NOT NULL DEFAULT '',
  CHECK (to_date IS NULL OR to_date >= from_date),
  CHECK ((second_id IS NULL) = (second_type IS NULL) AND (second_id IS NULL) = (second_role IS NULL))
);
CREATE INDEX asset_ownership_object_idx ON asset_ownership (object_id, role, from_date) WHERE deleted_at IS NULL;
CREATE INDEX asset_ownership_party_idx ON asset_ownership (party_id) WHERE deleted_at IS NULL;
CREATE INDEX asset_ownership_second_idx ON asset_ownership (second_id) WHERE deleted_at IS NULL;

CREATE TABLE asset_meter_reading (
  ${COMMON_COLUMNS_SQL},
  object_id TEXT NOT NULL REFERENCES asset_object (id),
  kind TEXT NOT NULL CHECK (kind IN ('reading', 'void', 'confirm')),
  read_at TEXT NOT NULL,
  value INTEGER NOT NULL CHECK (value >= 0),
  unit TEXT NOT NULL CHECK (unit IN ('km', 'hour', 'reading')),
  source_type TEXT,
  source_id TEXT CHECK (source_id IS NULL OR length(source_id) = 36),
  flag TEXT CHECK (flag IN ('backward', 'ahead', 'fast')),
  target_id TEXT REFERENCES asset_meter_reading (id),
  note TEXT NOT NULL DEFAULT '',
  voided_by TEXT REFERENCES asset_meter_reading (id),
  confirmed_by TEXT REFERENCES asset_meter_reading (id),
  CHECK ((kind = 'reading') = (target_id IS NULL)),
  CHECK ((source_type IS NULL) = (source_id IS NULL))
);
CREATE INDEX asset_meter_reading_object_idx ON asset_meter_reading (object_id, read_at, id) WHERE kind = 'reading';
CREATE INDEX asset_meter_reading_source_idx ON asset_meter_reading (object_id, source_type, source_id) WHERE source_id IS NOT NULL;

CREATE TABLE asset_plan_preset (
  ${COMMON_COLUMNS_SQL},
  type_id TEXT NOT NULL REFERENCES asset_type (id),
  code TEXT NOT NULL,
  code_key TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT '',
  interval_unit TEXT CHECK (interval_unit IN ('month', 'day')),
  interval_every INTEGER CHECK (interval_every BETWEEN 1 AND 999),
  meter_every INTEGER CHECK (meter_every > 0),
  reminder_days INTEGER NOT NULL DEFAULT 15 CHECK (reminder_days BETWEEN 0 AND 365),
  suggested INTEGER NOT NULL DEFAULT 1 CHECK (suggested IN (0, 1)),
  as_of TEXT,
  source TEXT NOT NULL CHECK (source IN ('package', 'user')),
  sort INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  CHECK ((interval_unit IS NULL) = (interval_every IS NULL)),
  CHECK (interval_unit IS NOT NULL OR meter_every IS NOT NULL)
);
${liveUniqueIndexSql("asset_plan_preset_code_idx", "asset_plan_preset", ["type_id", "code_key"])};

CREATE TABLE asset_plan_rule (
  ${COMMON_COLUMNS_SQL},
  object_id TEXT NOT NULL REFERENCES asset_object (id),
  preset_id TEXT REFERENCES asset_plan_preset (id),
  name TEXT NOT NULL,
  name_sort TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT '',
  interval_unit TEXT CHECK (interval_unit IN ('month', 'day')),
  interval_every INTEGER CHECK (interval_every BETWEEN 1 AND 999),
  calendar_rule TEXT CHECK (calendar_rule IS NULL OR json_valid(calendar_rule)),
  meter_every INTEGER CHECK (meter_every > 0),
  start_on TEXT NOT NULL,
  start_meter INTEGER CHECK (start_meter >= 0),
  reminder_days INTEGER NOT NULL DEFAULT 15 CHECK (reminder_days BETWEEN 0 AND 365),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  note TEXT NOT NULL DEFAULT '',
  CHECK ((interval_unit IS NULL) = (interval_every IS NULL)),
  CHECK (interval_unit IS NOT NULL OR calendar_rule IS NOT NULL OR meter_every IS NOT NULL)
);
CREATE INDEX asset_plan_rule_object_idx ON asset_plan_rule (object_id, name_sort) WHERE deleted_at IS NULL;
CREATE INDEX asset_plan_rule_preset_idx ON asset_plan_rule (object_id, preset_id) WHERE deleted_at IS NULL AND preset_id IS NOT NULL;

CREATE TABLE asset_plan_completion (
  ${COMMON_COLUMNS_SQL},
  rule_id TEXT NOT NULL REFERENCES asset_plan_rule (id),
  object_id TEXT NOT NULL REFERENCES asset_object (id),
  kind TEXT NOT NULL CHECK (kind IN ('done', 'void')),
  done_on TEXT NOT NULL,
  meter INTEGER CHECK (meter >= 0),
  source_type TEXT,
  source_id TEXT CHECK (source_id IS NULL OR length(source_id) = 36),
  target_id TEXT REFERENCES asset_plan_completion (id),
  note TEXT NOT NULL DEFAULT '',
  voided_by TEXT REFERENCES asset_plan_completion (id),
  CHECK ((kind = 'done') = (target_id IS NULL)),
  CHECK ((source_type IS NULL) = (source_id IS NULL))
);
CREATE INDEX asset_plan_completion_rule_idx ON asset_plan_completion (rule_id, done_on) WHERE kind = 'done';

CREATE TABLE asset_plan_state (
  rule_id TEXT PRIMARY KEY,
  object_id TEXT NOT NULL,
  last_done_on TEXT,
  last_done_meter INTEGER,
  next_on TEXT,
  next_meter INTEGER,
  current_meter INTEGER,
  usage_delta INTEGER,
  usage_days INTEGER,
  forecast_on TEXT,
  due_on TEXT,
  remind_on TEXT,
  meter_due INTEGER NOT NULL DEFAULT 0 CHECK (meter_due IN (0, 1))
);
CREATE INDEX asset_plan_state_remind_idx ON asset_plan_state (remind_on);
CREATE INDEX asset_plan_state_object_idx ON asset_plan_state (object_id);

CREATE TABLE asset_countable (
  ${COMMON_COLUMNS_SQL},
  object_id TEXT REFERENCES asset_object (id),
  kind TEXT NOT NULL,
  code TEXT NOT NULL,
  code_key TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  count INTEGER NOT NULL CHECK (count >= 0),
  out_of_service INTEGER NOT NULL DEFAULT 0 CHECK (out_of_service >= 0),
  capacity_each INTEGER CHECK (capacity_each >= 1),
  branch_id TEXT CHECK (branch_id IS NULL OR length(branch_id) = 36),
  note TEXT NOT NULL DEFAULT '',
  ${SEARCH_COLUMN_SQL}
);
${liveUniqueIndexSql("asset_countable_code_idx", "asset_countable", ["code_key"])};
CREATE INDEX asset_countable_object_idx ON asset_countable (object_id) WHERE deleted_at IS NULL;

CREATE TABLE asset_occupancy (
  ${COMMON_COLUMNS_SQL},
  object_id TEXT NOT NULL REFERENCES asset_object (id),
  kind TEXT NOT NULL CHECK (kind IN ('stay', 'promise')),
  occupant_type TEXT NOT NULL,
  occupant_id TEXT NOT NULL CHECK (length(occupant_id) = 36),
  occupant_name TEXT NOT NULL DEFAULT '',
  from_date TEXT NOT NULL,
  to_date TEXT,
  expires_at TEXT,
  source_type TEXT,
  source_id TEXT CHECK (source_id IS NULL OR length(source_id) = 36),
  closed_at TEXT,
  note TEXT NOT NULL DEFAULT '',
  CHECK (to_date IS NULL OR to_date >= from_date),
  CHECK ((kind = 'promise') = (expires_at IS NOT NULL))
);
CREATE INDEX asset_occupancy_object_idx ON asset_occupancy (object_id, from_date) WHERE deleted_at IS NULL;
CREATE INDEX asset_occupancy_occupant_idx ON asset_occupancy (occupant_id) WHERE deleted_at IS NULL;
CREATE INDEX asset_occupancy_source_idx ON asset_occupancy (source_id) WHERE deleted_at IS NULL AND source_id IS NOT NULL;
CREATE INDEX asset_occupancy_promise_idx ON asset_occupancy (expires_at) WHERE kind = 'promise' AND closed_at IS NULL AND deleted_at IS NULL;
`;

/**
 * Whoever changes a plan rule (an undo and a sync write the row, not the service) takes its derived
 * state away: the next read works it out again (`plans.settle`).
 */
const PLAN_STATE_SQL = `
CREATE TRIGGER asset_plan_rule_changed AFTER UPDATE ON asset_plan_rule BEGIN
  DELETE FROM asset_plan_state WHERE rule_id = NEW.id;
END;
`;

/** A code is unique where there is one: an object without an identity has a blank code. */
const OPTIONAL_CODE_SQL = `
DROP INDEX asset_object_code_idx;
CREATE UNIQUE INDEX asset_object_code_idx ON asset_object (type_id, code_key) WHERE deleted_at IS NULL AND code_key <> '';
`;

/** The steps, in order: step `n` takes the tables from version `n - 1` to `n`. */
const ASSET_SCHEMA_STEPS: readonly ModuleStep[] = Object.freeze([
  ASSET_SCHEMA_SQL,
  PLAN_STATE_SQL,
  OPTIONAL_CODE_SQL,
]);

/** The version this package's service expects. */
const ASSET_SCHEMA_VERSION = ASSET_SCHEMA_STEPS.length;

/** Options of `migrateAssetSchema`. */
type MigrateAssetOptions = {
  /** The host's transaction helper; default savepoints, which nest in the host's transaction. */
  transaction?: Transaction;
};

/**
 * Brings the module's tables to `ASSET_SCHEMA_VERSION` with `@handijitcom/data`'s module
 * migration (`migrateModule`, version in `asset_schema`), inside one transaction. Idempotent.
 * Call it from a step of the host's migration chain after `migrateDataTables` and
 * `@handijitcom/domain-custom-field`'s `migrateCustomFieldSchema`. A database newer than this
 * package throws data's `SchemaTooNewError` instead of being changed.
 */
const migrateAssetSchema = (
  db: SqlConnection,
  { transaction }: MigrateAssetOptions = {}
): { from: number; to: number } =>
  migrateModule(db, {
    name: "asset",
    steps: ASSET_SCHEMA_STEPS,
    ...(transaction === undefined ? {} : { transaction }),
  });

/**
 * The module as an engine's migration chain takes it (`@handijitcom/engine-kit`'s
 * `defineEngineModule`): its name, layer, tables and steps, after `customfield` (an object's
 * fields). `asset_schema`, the version table, is among the tables.
 */
const ASSET_MODULE = Object.freeze({
  name: "asset",
  layer: "domain",
  tables: Object.freeze(Object.values(ASSET_TABLES)),
  steps: ASSET_SCHEMA_STEPS,
  after: Object.freeze(["customfield"]),
} as const);

/** The version of the module's tables in `db` (0: none). Reads only. */
const assetSchemaVersion = (db: SqlConnection): number =>
  moduleSchemaVersion(db, "asset");

export {
  ASSET_MODULE,
  ASSET_SCHEMA_SQL,
  ASSET_SCHEMA_STEPS,
  ASSET_SCHEMA_VERSION,
  assetSchemaVersion,
  migrateAssetSchema,
};
export type { MigrateAssetOptions };
