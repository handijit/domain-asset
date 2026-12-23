import { describe, expect, test } from "vitest";

import { isAssetError } from "../../lib/index";
import { at, openAsset, ref } from "../support/db";

const refusal = (work: () => unknown) => {
  try {
    work();
  } catch (error) {
    if (isAssetError(error)) return error;
    throw error;
  }
  throw new Error("expected a refusal");
};

const setup = () => {
  const opened = openAsset();
  const arac = opened.vehicleType();
  const car = opened.asset.objects.save({
    id: null,
    typeId: arac.id,
    code: "34ABC123",
  });
  return { ...opened, arac, car };
};

describe("periodic plans", () => {
  test("Oto Servis V02/V07: 12 months or 10.000 km, whichever first, forecast from the readings", () => {
    const { asset, car, log } = setup();
    const first = asset.meters.post({
      objectId: car,
      at: at(-90),
      value: 10_000,
    });
    const plan = asset.plans.save({
      id: null,
      objectId: car,
      name: "Periyodik bakım",
      kind: "periyodik_bakim",
      interval: { unit: "month", every: 12 },
      meterEvery: 10_000,
      reminderDays: 15,
    });
    // Before any completion: from the start day (today) and the last reading.
    expect(asset.plans.get(plan)).toMatchObject({
      startOn: "2026-11-12",
      startMeter: 10_000,
      status: "ok",
      state: { nextOn: "2027-11-12", nextMeter: 20_000, forecastOn: null },
    });
    asset.plans.complete({
      ruleId: plan,
      doneOn: first.day,
      source: { type: "workorder.work_order", id: ref(1) },
    });
    asset.meters.post({ objectId: car, at: at(0), value: 13_000 });
    const view = asset.plans.get(plan)!;
    expect(view.state).toMatchObject({
      lastDoneOn: "2026-08-14",
      lastDoneMeter: 10_000,
      nextOn: "2027-08-14",
      nextMeter: 20_000,
      currentMeter: 13_000,
      usageDelta: 3000,
      usageDays: 90,
      forecastOn: "2027-06-10",
      dueOn: "2027-06-10",
      remindOn: "2027-05-26",
      meterDue: false,
    });
    expect(asset.plans.get(plan, { today: "2027-05-26" })?.status).toBe(
      "upcoming"
    );
    expect(asset.plans.get(plan, { today: "2027-06-11" })?.status).toBe(
      "overdue"
    );
    expect(log.of("asset.plan.completed")).toHaveLength(1);
    // The reminder list.
    expect(asset.plans.due()).toEqual([]);
    expect(
      asset.plans
        .due({ on: "2027-05-01", withinDays: 30 })
        .map((item) => item.id)
    ).toEqual([plan]);
    expect(asset.plans.due({ on: "2027-05-26", objectIds: [] })).toEqual([]);
    expect(
      asset.plans.due({ on: "2027-05-26", objectIds: [car] })
    ).toHaveLength(1);
    expect(
      asset.plans.due({ on: "2027-05-26", branchIds: [ref(9)] })
    ).toHaveLength(1);
  });

  test("a reading past the threshold makes the plan due at once", () => {
    const { asset, car } = setup();
    const plan = asset.plans.save({
      id: null,
      objectId: car,
      name: "Yağ",
      meterEvery: 5_000,
      startMeter: 1_000,
    });
    expect(asset.plans.get(plan)?.state.currentMeter).toBeNull();
    asset.meters.post({ objectId: car, at: at(0), value: 6_000 });
    expect(asset.plans.get(plan)).toMatchObject({
      status: "due",
      state: { meterDue: true, dueOn: "2026-11-12" },
    });
    expect(asset.plans.due().map((item) => item.id)).toEqual([plan]);
    // A completion without its meter takes the last reading of that day.
    const done = asset.plans.complete({ ruleId: plan, doneOn: "2026-11-12" });
    expect(done.meter).toBeNull();
    expect(asset.plans.get(plan)?.state).toMatchObject({
      lastDoneMeter: 6_000,
      nextMeter: 11_000,
      meterDue: false,
    });
    expect(asset.plans.due()).toEqual([]);
  });

  test("a completion is recorded once per source and can be voided", () => {
    const { asset, car } = setup();
    const plan = asset.plans.save({
      id: null,
      objectId: car,
      name: "Muayene",
      interval: { unit: "day", every: 730 },
      startOn: "2026-01-01",
      reminderDays: 30,
    });
    const source = { type: "workorder.work_order", id: ref(2) };
    const done = asset.plans.complete({
      ruleId: plan,
      doneOn: "2026-03-01",
      meter: 900,
      source,
      note: "Tamam",
    });
    expect(
      asset.plans.complete({ ruleId: plan, doneOn: "2026-04-01", source }).id
    ).toBe(done.id);
    expect(asset.plans.get(plan)?.state.nextOn).toBe("2028-02-29");
    const voided = asset.plans.voidCompletion(done.id, "Yanlış plan");
    expect(voided.voided).toBe(true);
    expect(asset.plans.get(plan)?.state).toMatchObject({
      lastDoneOn: null,
      nextOn: "2028-01-01",
    });
    expect(asset.plans.completions(plan).map((item) => item.voided)).toEqual([
      true,
    ]);
    expect(
      refusal(() => asset.plans.voidCompletion(done.id, "Yine")).code
    ).toBe("WRONG_STATUS");
    expect(refusal(() => asset.plans.voidCompletion(ref(3), "x")).code).toBe(
      "NOT_FOUND"
    );
    const again = asset.plans.complete({ ruleId: plan, doneOn: "2026-05-01" });
    expect(
      refusal(() => asset.plans.voidCompletion(again.id, "")).fields
    ).toEqual([{ field: "reason", message: "İptal nedenini yazın." }]);
    // A completion of a removed rule can still be voided.
    asset.plans.remove(plan, asset.plans.get(plan)!.version);
    expect(asset.plans.voidCompletion(again.id, "Kaldırıldı").voided).toBe(
      true
    );
  });

  test("save checks its input, keeps what an update leaves out, and refuses a meter plan without a meter", () => {
    const { asset, car, classroomType } = setup();
    const error = refusal(() =>
      asset.plans.save({
        id: null,
        objectId: car,
        name: "",
        kind: "k".repeat(41),
        interval: { unit: "week" as never, every: 0 },
        meterEvery: -5,
        startOn: "2026-02-31",
        startMeter: 5,
        reminderDays: 400,
        note: "n".repeat(2001),
      })
    );
    expect(error.fields.map((issue) => issue.field)).toEqual([
      "name",
      "kind",
      "interval.unit",
      "interval.every",
      "meterEvery",
      "startOn",
      "reminderDays",
      "note",
    ]);
    expect(
      refusal(() => asset.plans.save({ id: null, objectId: car, name: "Boş" }))
        .fields
    ).toEqual([
      {
        field: "interval",
        message: "Plan için bir tarih aralığı ya da sayaç aralığı girin.",
      },
    ]);
    expect(
      refusal(() =>
        asset.plans.save({
          id: null,
          objectId: car,
          name: "x".repeat(201),
          meterEvery: 10,
          startMeter: -1,
        })
      ).fields.map((issue) => issue.field)
    ).toEqual(["name", "startMeter"]);
    const room = asset.objects.save({
      id: null,
      typeId: classroomType().id,
      code: "D1",
    });
    expect(
      refusal(() =>
        asset.plans.save({
          id: null,
          objectId: room,
          name: "Klima",
          meterEvery: 100,
        })
      ).fields
    ).toEqual([
      {
        field: "meterEvery",
        message: "Sayacı olmayan nesneye sayaç aralıklı plan girilemez.",
      },
    ]);
    const plan = asset.plans.save({
      id: null,
      objectId: room,
      name: "Klima bakımı",
      interval: { unit: "month", every: 6 },
      startOn: "2026-05-01",
      active: false,
      note: "Filtre",
    });
    asset.plans.save({
      id: plan,
      version: asset.plans.get(plan)!.version,
      objectId: room,
      name: "Klima bakımı",
    });
    expect(asset.plans.get(plan)).toMatchObject({
      interval: { unit: "month", every: 6 },
      startOn: "2026-05-01",
      active: false,
      note: "Filtre",
      status: "inactive",
      meterEvery: null,
      startMeter: null,
    });
    expect(asset.plans.list(room).map((item) => item.id)).toEqual([plan]);
    expect(
      refusal(() =>
        asset.plans.save({
          id: plan,
          version: asset.plans.get(plan)!.version,
          objectId: car,
          name: "Taşı",
          interval: { unit: "day", every: 1 },
        })
      ).fields
    ).toEqual([
      { field: "objectId", message: "Planın nesnesi değiştirilemez." },
    ]);
    expect(
      refusal(() => asset.plans.save({ id: ref(4), objectId: room, name: "x" }))
        .code
    ).toBe("NOT_FOUND");
    expect(
      refusal(() => asset.plans.save({ id: null, objectId: ref(4), name: "x" }))
        .code
    ).toBe("NOT_FOUND");
    expect(
      refusal(() =>
        asset.plans.complete({
          ruleId: plan,
          doneOn: "x",
          meter: -1,
          source: { type: "?", id: "?" },
          note: "n".repeat(2001),
        })
      ).fields.map((issue) => issue.field)
    ).toEqual(["doneOn", "meter", "source", "note"]);
    expect(
      refusal(() =>
        asset.plans.complete({ ruleId: ref(4), doneOn: "2026-01-01" })
      ).code
    ).toBe("NOT_FOUND");
  });

  test("remove drops the rule and its state; rebuild remakes the states", () => {
    const { asset, car, db } = setup();
    const plan = asset.plans.save({
      id: null,
      objectId: car,
      name: "A",
      interval: { unit: "month", every: 1 },
    });
    const other = asset.plans.save({
      id: null,
      objectId: car,
      name: "B",
      meterEvery: 100,
    });
    db.exec("DELETE FROM asset_plan_state");
    expect(asset.plans.list(car)).toHaveLength(2);
    expect(asset.plans.rebuild([car])).toBe(2);
    expect(asset.plans.list(car).map((item) => item.name)).toEqual(["A", "B"]);
    expect(asset.plans.rebuild([])).toBe(0);
    expect(asset.plans.rebuild()).toBe(2);
    asset.plans.remove(plan, asset.plans.get(plan)!.version);
    expect(asset.plans.get(plan)).toBeNull();
    expect(asset.plans.list(car).map((item) => item.id)).toEqual([other]);
    expect(refusal(() => asset.plans.remove(plan, 9)).code).toBe("NOT_FOUND");
  });

  test("the plans of a removed object leave the reminder list", () => {
    const { asset, car } = setup();
    asset.plans.save({
      id: null,
      objectId: car,
      name: "A",
      interval: { unit: "day", every: 1 },
      startOn: "2026-01-01",
    });
    expect(asset.plans.due()).toHaveLength(1);
    asset.objects.remove(car, asset.objects.get(car)!.version);
    expect(asset.plans.due()).toEqual([]);
  });
});
