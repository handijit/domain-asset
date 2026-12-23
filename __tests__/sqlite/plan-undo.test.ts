import { createUndoStack } from "@handijitcom/data/sqlite";
import { describe, expect, test } from "vitest";

import { ASSET_TABLES } from "../../lib/sqlite";
import { openAsset } from "../support/db";

// An undo writes the rule's row, not through the service: what is derived from it must follow.

const setup = () => {
  const { asset, data, db, vehicleType } = openAsset();
  const car = asset.objects.save({
    id: null,
    typeId: vehicleType().id,
    code: "34ABC123",
  });
  const plan = asset.plans.save({
    id: null,
    objectId: car,
    name: "Yağ değişimi",
    interval: { unit: "month", every: 6 },
    startOn: "2026-11-01",
  });
  const undo = createUndoStack(data, { tables: Object.values(ASSET_TABLES) });
  const states = () =>
    db.prepare("SELECT COUNT(*) AS n FROM asset_plan_state").get();
  return { asset, car, plan, undo, states };
};

describe("a plan written past the service", () => {
  test("is in the lists again when its removal is undone", () => {
    const { asset, car, plan, states, undo } = setup();
    undo.track("Plan silindi", () => asset.plans.remove(plan, 1));
    expect(asset.plans.list(car)).toEqual([]);
    expect(states()).toEqual({ n: 0 });
    undo.undo();
    expect(asset.plans.list(car).map(({ state }) => state.dueOn)).toEqual([
      "2027-05-01",
    ]);
    expect(
      asset.plans.due({ on: "2027-05-01" }).map(({ name }) => name)
    ).toEqual(["Yağ değişimi"]);
  });

  test("has its own next day again when its change is undone", () => {
    const { asset, car, plan, undo } = setup();
    undo.track("Bakım aralığı", () =>
      asset.plans.save({
        id: plan,
        version: 1,
        objectId: car,
        name: "Yağ değişimi",
        interval: { unit: "month", every: 1 },
      })
    );
    expect(asset.plans.get(plan)?.state.dueOn).toBe("2026-12-01");
    undo.undo();
    expect(asset.plans.settle()).toBe(1);
    expect(asset.plans.settle()).toBe(0);
    expect(asset.plans.get(plan)?.state.dueOn).toBe("2027-05-01");
  });
});
