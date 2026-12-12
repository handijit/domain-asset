#!/bin/sh
# The gate measures the source; this measures the tarball a consumer installs. It packs the built
# package, installs the tarball into an empty project with its peers from npm, loads every entry
# by its published name as an ES module and as CommonJS, and runs real work through each: a
# migrated file where a vehicle type is installed, a car saved and found by its plate typed with
# spaces, two readings forecast its 12 month / 10.000 km plan, and a refusal carries its reason.
# Run it after `npm run build`. Network access is needed for the peers.
set -e

ROOT="$(pwd)"
TARBALL="$ROOT/$(npm pack --silent | tail -n 1)"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"; rm -f "$TARBALL"' EXIT
cd "$WORK"
npm init -y >/dev/null
npm install --ignore-scripts --no-audit --no-fund --loglevel=error \
  "$TARBALL" "@handijitcom/app-kit@^1.0.0" "@handijitcom/data@^2.1.0" \
  "@handijitcom/date@^1.0.0" "@handijitcom/domain-custom-field@^1.0.0" \
  "@handijitcom/recurrence@^1.0.0" "@handijitcom/tr@^1.1.0"

cat > esm.mjs <<'JS'
import { DatabaseSync } from "node:sqlite";

import { createDataContext, migrateDataTables } from "@handijitcom/data/sqlite";
import { migrateCustomFieldSchema, registerCustomFieldFunctions } from "@handijitcom/domain-custom-field/sqlite";
import { isAssetError, lookupKeys } from "@handijitcom/domain-asset";
import { createAssetService, migrateAssetSchema } from "@handijitcom/domain-asset/sqlite";
import { vehicleTypeSchema } from "@handijitcom/domain-asset/testing";

const db = new DatabaseSync(":memory:");
migrateDataTables(db);
migrateCustomFieldSchema(db);
registerCustomFieldFunctions(db);
migrateAssetSchema(db);
const asset = createAssetService(createDataContext(db));
const arac = asset.objectTypes.define("arac", vehicleTypeSchema());
const car = asset.objects.save({ id: null, typeId: arac.id, code: "34 abc 123" });
asset.meters.post({ objectId: car, at: "2026-08-14T09:00:00.000Z", value: 10000 });
asset.meters.post({ objectId: car, at: "2026-11-12T06:00:00.000Z", value: 13000 });
const plan = asset.plans.save({
  id: null, objectId: car, name: "Periyodik bakım", interval: { unit: "month", every: 12 },
  meterEvery: 10000, startOn: "2026-08-14", startMeter: 10000,
});
let reason;
try {
  asset.objects.save({ id: null, typeId: arac.id, code: "34ABC123" });
} catch (error) {
  if (isAssetError(error)) reason = error.details.reason;
}
if (
  asset.objects.lookup("34 ABC 123")[0] !== car ||
  lookupKeys("34 abc 123").length !== 2 ||
  asset.plans.get(plan, { today: "2026-11-12" }).state.dueOn !== "2027-06-10" ||
  reason !== "invalid"
)
  throw new Error("ESM: the entries do not work together");
console.log("@handijitcom/domain-asset and its /sqlite, /testing entries: ESM OK");
JS

cat > cjs.cjs <<'JS'
const { DatabaseSync } = require("node:sqlite");

const { migrateDataTables } = require("@handijitcom/data/sqlite");
const { migrateCustomFieldSchema } = require("@handijitcom/domain-custom-field/sqlite");
const { AssetError, planStatusOf } = require("@handijitcom/domain-asset");
const { migrateAssetSchema, ASSET_SCHEMA_VERSION } = require("@handijitcom/domain-asset/sqlite");
const { createEventLog } = require("@handijitcom/domain-asset/testing");

if (
  new AssetError("x", "BLOCKED").name !== "AssetError" ||
  planStatusOf({ dueOn: "2026-01-01", remindOn: null, meterDue: false }, true, "2026-01-02") !== "overdue" ||
  createEventLog().events.length !== 0
)
  throw new Error("CJS: the pure or testing entry is broken");
const db = new DatabaseSync(":memory:");
migrateDataTables(db);
migrateCustomFieldSchema(db);
if (migrateAssetSchema(db).to !== ASSET_SCHEMA_VERSION) throw new Error("CJS: the sqlite entry is broken");
console.log("@handijitcom/domain-asset and its /sqlite, /testing entries: CJS OK");
JS

node esm.mjs
node cjs.cjs
