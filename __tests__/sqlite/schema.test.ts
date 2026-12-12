import { DatabaseSync } from "node:sqlite";

import { migrateDataTables } from "@handijitcom/data/sqlite";
import { migrateCustomFieldSchema } from "@handijitcom/domain-custom-field/sqlite";
import { describe, expect, test } from "vitest";

import {
  ASSET_MODULE,
  ASSET_SCHEMA_STEPS,
  ASSET_SCHEMA_VERSION,
  ASSET_TABLES,
  assetSchemaVersion,
  migrateAssetSchema,
} from "../../lib/sqlite";

describe("the schema", () => {
  test("one step, idempotent, inside the host's transaction when given", () => {
    const db = new DatabaseSync(":memory:");
    migrateDataTables(db);
    migrateCustomFieldSchema(db);
    expect(assetSchemaVersion(db)).toBe(0);
    let wrapped = 0;
    expect(
      migrateAssetSchema(db, {
        transaction: (work) => {
          wrapped += 1;
          return work();
        },
      })
    ).toEqual({ from: 0, to: 1 });
    expect(wrapped).toBe(1);
    expect(migrateAssetSchema(db)).toEqual({ from: 1, to: 1 });
    expect(assetSchemaVersion(db)).toBe(ASSET_SCHEMA_VERSION);
    expect(ASSET_SCHEMA_STEPS).toHaveLength(1);
    const tables = (
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'asset_%' ORDER BY name"
        )
        .all() as { name: string }[]
    ).map((row) => row.name);
    // Every declared table exists, with every declared column.
    for (const table of Object.values(ASSET_TABLES)) {
      expect(tables).toContain(table.name);
      const columns = (
        db.prepare(`PRAGMA table_info(${table.name})`).all() as {
          name: string;
        }[]
      ).map((row) => row.name);
      for (const column of Object.keys(table.columns))
        expect(columns, `${table.name}.${column}`).toContain(column);
    }
    expect(ASSET_MODULE).toMatchObject({
      name: "asset",
      layer: "domain",
      after: ["customfield"],
      steps: ASSET_SCHEMA_STEPS,
    });
    expect(
      ASSET_MODULE.tables.every((table) => table.name.startsWith("asset_"))
    ).toBe(true);
  });
});
