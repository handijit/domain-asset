import { describe, expect, test } from "vitest";

import * as pure from "../lib/index";
import * as sqlite from "../lib/sqlite";
import * as testing from "../lib/testing";

// The public surface of every entry, name for name (NPM_PACKAGE.md section 12): a name missing
// or added here is a breaking change or a new feature, never an accident.

describe("entries", () => {
  test("the pure entry", () => {
    expect(Object.keys(pure).sort()).toEqual([
      "ASSET_REFUSAL_CODES",
      "ASSET_TEXTS",
      "AssetError",
      "DEFAULT_AGE_MONTHS",
      "DEFAULT_MAX_DAILY_KM",
      "DEFAULT_PARTY_TYPE",
      "DEFAULT_REMINDER_DAYS",
      "FORECAST",
      "LIMITS",
      "METER_FACTOR_ONE",
      "METER_UNITS",
      "OBJECT_ENTITY",
      "OBJECT_STATUSES",
      "OCCUPANCY_KINDS",
      "OWNERSHIP_ROLES",
      "PLAN_SCALE",
      "PLAN_STATUSES",
      "READING_FLAGS",
      "SECOND_ROLES",
      "TYPE_ENTITY",
      "TYPE_SOURCES",
      "addMonths",
      "ageOn",
      "assetError",
      "calendarRule",
      "fullMonthsBetween",
      "identityKey",
      "invalidFields",
      "isAssetError",
      "isNoIdentity",
      "isPlanRegion",
      "judgeReading",
      "lookupKeys",
      "mergeAssetTexts",
      "meterUsage",
      "monthsWindow",
      "normalizeIdentity",
      "planStateOf",
      "planStatusOf",
      "reviveAssetError",
    ]);
    expect(pure.OBJECT_STATUSES).toEqual([
      "active",
      "faulty",
      "inactive",
      "retired",
    ]);
    expect(Object.isFrozen(pure.ASSET_REFUSAL_CODES)).toBe(true);
  });

  test("the sqlite and testing entries", () => {
    expect(Object.keys(sqlite).sort()).toEqual([
      "ASSET_MODULE",
      "ASSET_SCHEMA_SQL",
      "ASSET_SCHEMA_STEPS",
      "ASSET_SCHEMA_VERSION",
      "ASSET_TABLES",
      "assetSchemaVersion",
      "createAssetService",
      "migrateAssetSchema",
      "typeScope",
    ]);
    expect(Object.keys(testing).sort()).toEqual([
      "classroomTypeSchema",
      "createEventLog",
      "vehicleTypeSchema",
    ]);
  });
});
