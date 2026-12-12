import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import {
  migrateCustomFieldSchema,
  registerCustomFieldFunctions,
} from "@handijitcom/domain-custom-field/sqlite";
import { expect, test } from "vitest";

import { isAssetError } from "../lib/index";
import { createAssetService, migrateAssetSchema } from "../lib/sqlite";

// The README's quick start, as written there.
test("quick start", () => {
  const db = new DatabaseSync(":memory:");
  migrateDataTables(db);
  migrateCustomFieldSchema(db);
  registerCustomFieldFunctions(db);
  migrateAssetSchema(db);
  const asset = createAssetService(createDataContext(db));

  const arac = asset.objectTypes.define("arac", {
    name: "Araç",
    identity: {
      code: { label: "Plaka", compact: true },
      second: { label: "Şasi no", compact: true, unique: true },
    },
    meterUnit: "km",
    fields: [{ key: "marka", label: "Marka", type: "text" }],
  });
  const car = asset.objects.save({
    id: null,
    typeId: arac.id,
    code: "34 abc 123",
    custom: { marka: "Renault" },
  });
  expect(asset.objects.get(car)).toMatchObject({
    code: "34ABC123",
    custom: { marka: "Renault" },
  });
  expect(arac.maxDailyIncrease).toBe(1500);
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
  expect(asset.plans.get(plan, { today: "2026-11-12" })?.state.dueOn).toBe(
    "2027-06-10"
  );

  let reason: unknown;
  try {
    asset.objects.save({ id: null, typeId: arac.id, code: "34ABC123" });
  } catch (error) {
    if (isAssetError(error)) reason = error.details.reason;
  }
  expect(reason).toBe("invalid");
});
