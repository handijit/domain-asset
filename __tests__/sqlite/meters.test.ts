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

describe("the meter reading ledger", () => {
  test("Oto Servis §3.1: backward or more than 1.500 km a day is suspicious and does not count", () => {
    const { asset, car, log } = setup();
    const first = asset.meters.post({
      objectId: car,
      at: at(-10),
      value: 50_000,
    });
    expect(first).toMatchObject({
      value: 50_000,
      unit: "km",
      flag: null,
      trusted: true,
      voided: false,
      confirmed: false,
      source: null,
      day: "2026-11-02",
    });
    const back = asset.meters.post({
      objectId: car,
      at: at(-5),
      value: 49_000,
    });
    expect(back).toMatchObject({ flag: "backward", trusted: false });
    const fast = asset.meters.post({
      objectId: car,
      at: at(-4),
      value: 70_000,
    });
    expect(fast.flag).toBe("fast");
    // 6 days × 1.500 km = 9.000 km allowed after the first reading.
    const ok = asset.meters.post({ objectId: car, at: at(-4), value: 59_000 });
    expect(ok.flag).toBeNull();
    expect(asset.meters.last(car)?.id).toBe(ok.id);
    // A reading entered late above the next trusted one is ahead.
    const late = asset.meters.post({
      objectId: car,
      at: at(-7),
      value: 60_000,
    });
    expect(late.flag).toBe("ahead");
    expect(log.of("asset.meter.posted")).toHaveLength(5);
    // Latest first; two readings of one instant, the later entry first (id order).
    expect(asset.meters.history(car).map((reading) => reading.value)).toEqual([
      59_000, 70_000, 49_000, 60_000, 50_000,
    ]);
    expect(asset.meters.history(car, { limit: 2 })).toHaveLength(2);
  });

  test("a confirmed flagged reading counts; a voided one never does", () => {
    const { asset, car, log } = setup();
    asset.meters.post({ objectId: car, at: at(-10), value: 50_000 });
    const replaced = asset.meters.post({
      objectId: car,
      at: at(-2),
      value: 120,
    });
    expect(replaced.flag).toBe("backward");
    const confirmed = asset.meters.confirm(replaced.id, "Gösterge değişti");
    expect(confirmed).toMatchObject({ confirmed: true, trusted: true });
    expect(asset.meters.last(car)?.value).toBe(120);
    expect(refusal(() => asset.meters.confirm(replaced.id)).code).toBe(
      "WRONG_STATUS"
    );
    const voided = asset.meters.void(replaced.id, "Yanlış araç");
    expect(voided).toMatchObject({ voided: true, trusted: false });
    expect(asset.meters.last(car)?.value).toBe(50_000);
    expect(log.of("asset.meter.voided")).toHaveLength(1);
    expect(refusal(() => asset.meters.void(replaced.id, "Yine")).message).toBe(
      "Bu okuma zaten iptal edilmiş."
    );
    expect(refusal(() => asset.meters.confirm(replaced.id)).message).toBe(
      "Bu okuma zaten iptal edilmiş."
    );
    const plain = asset.meters.post({
      objectId: car,
      at: at(-1),
      value: 50_100,
    });
    expect(refusal(() => asset.meters.confirm(plain.id)).message).toBe(
      "Yalnız şüpheli işaretlenmiş okuma onaylanır."
    );
    expect(refusal(() => asset.meters.void(plain.id, " ")).fields).toEqual([
      { field: "reason", message: "İptal nedenini yazın." },
    ]);
    expect(
      refusal(() => asset.meters.confirm(plain.id, "x".repeat(2001))).message
    ).toBe("Yalnız şüpheli işaretlenmiş okuma onaylanır.");
    // The void and confirm rows are not readings.
    const voidRow = asset.meters
      .history(car)
      .find((reading) => reading.id === replaced.id);
    expect(voidRow?.voided).toBe(true);
    expect(asset.meters.history(car)).toHaveLength(3);
    expect(asset.meters.get(replaced.id)?.voided).toBe(true);
    expect(asset.meters.get(ref(1))).toBeNull();
    expect(refusal(() => asset.meters.void(ref(1), "x")).code).toBe(
      "NOT_FOUND"
    );
  });

  test("the confirm note is checked", () => {
    const { asset, car } = setup();
    asset.meters.post({ objectId: car, at: at(-10), value: 50_000 });
    const back = asset.meters.post({ objectId: car, at: at(-2), value: 1 });
    expect(
      refusal(() => asset.meters.confirm(back.id, "x".repeat(2001))).fields
    ).toEqual([
      { field: "note", message: "Not en çok 2000 karakter olabilir." },
    ]);
  });

  test("a work order posts its reading once", () => {
    const { asset, car } = setup();
    const source = { type: "workorder.work_order", id: ref(5) };
    const first = asset.meters.post({
      objectId: car,
      value: 1000,
      source,
      note: "Kabul",
    });
    const again = asset.meters.post({ objectId: car, value: 1200, source });
    expect(again.id).toBe(first.id);
    expect(first).toMatchObject({
      source,
      note: "Kabul",
      at: expect.any(String),
    });
    asset.meters.void(first.id, "Yanlış");
    expect(
      asset.meters.post({ objectId: car, value: 1200, source }).id
    ).not.toBe(first.id);
  });

  test("the type's average factor flags a jump over the usage", () => {
    const { asset } = openAsset();
    const forklift = asset.objectTypes.save({
      id: null,
      code: "forklift",
      name: "Forklift",
      meterUnit: "hour",
      averageFactor: 5,
    });
    const id = asset.objects.save({ id: null, typeId: forklift, code: "F1" });
    asset.meters.post({ objectId: id, at: at(-30), value: 1000 });
    asset.meters.post({ objectId: id, at: at(-10), value: 1200 });
    // 10 a day for 20 days; 5 × 10 × 10 days = 500 allowed.
    expect(
      asset.meters.post({ objectId: id, at: at(0), value: 1700 }).flag
    ).toBeNull();
    expect(
      asset.meters.post({ objectId: id, at: at(1), value: 2300 }).flag
    ).toBe("fast");
  });

  test("every input is checked; an object without a meter takes none", () => {
    const { asset, car, classroomType } = setup();
    const error = refusal(() =>
      asset.meters.post({
        objectId: car,
        at: "dün",
        value: -1,
        source: { type: "x", id: "y" },
        note: "n".repeat(2001),
      })
    );
    expect(error.fields.map((issue) => issue.field)).toEqual([
      "value",
      "at",
      "source",
      "note",
    ]);
    const room = asset.objects.save({
      id: null,
      typeId: classroomType().id,
      code: "D1",
    });
    expect(
      refusal(() => asset.meters.post({ objectId: room, value: 1 })).message
    ).toBe("Bu türdeki nesnelerin sayacı yok.");
    expect(
      refusal(() => asset.meters.post({ objectId: ref(3), value: 1 })).code
    ).toBe("NOT_FOUND");
  });
});
