import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import type { DataContext } from "@handijitcom/data/sqlite";
import {
  migrateCustomFieldSchema,
  registerCustomFieldFunctions,
} from "@handijitcom/domain-custom-field/sqlite";

import type { AssetType } from "../../lib/index";
import type { AssetServiceOptions } from "../../lib/sqlite";
import { createAssetService, migrateAssetSchema } from "../../lib/sqlite";
import {
  classroomTypeSchema,
  createEventLog,
  vehicleTypeSchema,
} from "../../lib/testing";

/** Thursday 12 November 2026, 10:00 in Istanbul. */
const NOW = Date.parse("2026-11-12T07:00:00.000Z");

const DAY = 86_400_000;

/** An instant `days` days and `hours` hours from `NOW` (ISO 8601 UTC). */
const at = (days: number, hours = 0): string =>
  new Date(NOW + days * DAY + hours * 3_600_000).toISOString();

/** A well-formed id no record has (UUIDv7 text, numbered). */
const ref = (n: number): string =>
  `0193a3c4-7e21-7a3b-9c4d-${String(n).padStart(12, "0")}`;

/** A fresh in-memory database with data's, domain-custom-field's and this module's tables. */
const openDb = (path = ":memory:"): DatabaseSync => {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON");
  migrateDataTables(db);
  migrateCustomFieldSchema(db);
  registerCustomFieldFunctions(db);
  migrateAssetSchema(db);
  return db;
};

/**
 * The service over a fresh database, an event log and a clock at `NOW` that moves 1 ms a read
 * (`clock.advanceDays` moves it on).
 */
const openAsset = (
  options: Partial<AssetServiceOptions> = {},
  { path = ":memory:" }: { path?: string } = {}
) => {
  const db = openDb(path);
  let now = NOW;
  const clock = {
    advanceDays: (days: number): void => {
      now += days * DAY;
    },
    set: (instant: string): void => {
      now = Date.parse(instant);
    },
  };
  const data: DataContext = createDataContext(db, {
    now: () => (now += 1),
    actor: () => "u1",
  });
  const log = createEventLog();
  const asset = createAssetService(data, { onEvent: log.onEvent, ...options });
  const vehicleType = (): AssetType =>
    asset.objectTypes.define("arac", vehicleTypeSchema());
  const classroomType = (): AssetType =>
    asset.objectTypes.define("derslik", classroomTypeSchema());
  return { db, data, asset, log, clock, vehicleType, classroomType };
};

/** The refusal a call throws: its code, its `details.reason`, its field names and sentence. */
const refusal = (
  call: () => unknown
): { code: string; reason: unknown; fields: string[]; message: string } => {
  try {
    call();
  } catch (error) {
    const e = error as {
      code: string;
      details?: { reason?: unknown };
      fields?: readonly { field: string }[];
      message: string;
    };
    return {
      code: e.code,
      reason: e.details?.reason,
      fields: (e.fields ?? []).map((issue) => issue.field),
      message: e.message,
    };
  }
  throw new Error("expected a refusal");
};

export { at, NOW, openAsset, openDb, ref, refusal };
