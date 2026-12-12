import { describe, expect, test } from "vitest";

import type { AssetTypeId, ObjectId } from "../../lib/index";
import { at, openAsset, ref, refusal } from "../support/db";

const setup = () => {
  const opened = openAsset();
  const arac = opened.vehicleType();
  const derslik = opened.classroomType();
  const car = opened.asset.objects.save({
    id: null,
    typeId: arac.id,
    code: "34ABC123",
  });
  return { ...opened, arac, derslik, car };
};

describe("plan presets (service engine E7)", () => {
  test("E7: a type's default rule set gives an object several rules once; a removed package preset stays removed", () => {
    const { asset, arac, car } = setup();
    const bakim = asset.plans.definePreset(arac.id, "bakim", {
      name: "Periyodik bakım",
      kind: "periyodik_bakim",
      interval: { unit: "month", every: 12 },
      meterEvery: 10_000,
      asOf: "2026-01-01",
      sort: 1,
    });
    expect(bakim).toMatchObject({
      typeId: arac.id,
      code: "bakim",
      interval: { unit: "month", every: 12 },
      meterEvery: 10_000,
      reminderDays: 15,
      suggested: true,
      asOf: "2026-01-01",
      source: "package",
      sort: 1,
      note: "",
    });
    // Defining again (every start of the program) answers the stored preset.
    expect(
      asset.plans.definePreset(arac.id, " BAKIM ", { name: "Başka" }).id
    ).toBe(bakim.id);
    const muayene = asset.plans.definePreset(arac.id, "muayene", {
      name: "Muayene",
      kind: "muayene",
      interval: { unit: "month", every: 24 },
      suggested: false,
    });
    expect(asset.plans.presets(arac.id).map((p) => p.code)).toEqual([
      "muayene",
      "bakim",
    ]);
    asset.meters.post({ objectId: car, at: at(-1), value: 42_000 });
    const made = asset.plans.applyPresets(car, { startOn: "2026-11-01" });
    expect(made).toHaveLength(2);
    // Two rules on one object, each from its preset (E7: several rules per object).
    const rules = asset.plans.list(car, { today: "2026-11-12" });
    expect(rules.map((rule) => rule.name)).toEqual([
      "Muayene",
      "Periyodik bakım",
    ]);
    expect(rules[1]).toMatchObject({
      startOn: "2026-11-01",
      startMeter: 42_000,
      state: { nextOn: "2027-11-01", nextMeter: 52_000 },
    });
    expect(asset.plans.applyPresets(car)).toEqual([]);
    // A preset removed by the user is not brought back by the sector's start.
    asset.plans.removePreset(muayene.id, muayene.version);
    expect(asset.plans.getPreset(muayene.id)).toBeNull();
    expect(
      asset.plans.definePreset(arac.id, "muayene", { name: "Muayene" }).id
    ).toBe(muayene.id);
    expect(asset.plans.presets(arac.id).map((p) => p.code)).toEqual(["bakim"]);
    // The user may take the code again on purpose.
    const again = asset.plans.savePreset({
      id: null,
      typeId: arac.id,
      code: "muayene",
      name: "Araç muayenesi",
      interval: { unit: "day", every: 730 },
      reminderDays: 30,
      note: "TÜVTÜRK",
    });
    expect(asset.plans.getPreset(again)).toMatchObject({
      source: "user",
      suggested: true,
      interval: { unit: "day", every: 730 },
      reminderDays: 30,
      note: "TÜVTÜRK",
    });
    // An object gets only the presets `codes` names; a rule made before stays.
    const other = asset.objects.save({
      id: null,
      typeId: arac.id,
      code: "06ZZ1",
    });
    const only = asset.plans.applyPresets(other, {
      codes: ["muayene"],
      startMeter: null,
    });
    expect(only).toHaveLength(1);
    expect(asset.plans.get(only[0]!)).toMatchObject({
      name: "Araç muayenesi",
      meterEvery: null,
    });
    expect(
      refusal(() => asset.plans.applyPresets(other, { codes: ["yok"] }))
    ).toMatchObject({
      code: "NOT_FOUND",
      reason: "plans.presetNotFound",
      fields: ["codes"],
    });
    expect(
      refusal(() => asset.plans.applyPresets(ref(9) as ObjectId))
    ).toMatchObject({ code: "NOT_FOUND", reason: "objects.notFound" });
    // A change keeps what it leaves out.
    const stored = asset.plans.getPreset(again)!;
    asset.plans.savePreset({
      id: again,
      version: stored.version,
      typeId: arac.id,
      code: "muayene",
      name: "Muayene",
    });
    expect(asset.plans.getPreset(again)).toMatchObject({
      name: "Muayene",
      interval: { unit: "day", every: 730 },
      reminderDays: 30,
      note: "TÜVTÜRK",
      asOf: null,
      sort: 0,
      suggested: true,
    });
    asset.plans.savePreset({
      id: again,
      version: asset.plans.getPreset(again)!.version,
      typeId: arac.id,
      code: "muayene",
      name: "Muayene",
      interval: null,
      meterEvery: 15_000,
      suggested: false,
      asOf: "2026-06-01",
      sort: 3,
      kind: "muayene",
    });
    expect(asset.plans.getPreset(again)).toMatchObject({
      interval: null,
      meterEvery: 15_000,
      suggested: false,
      asOf: "2026-06-01",
      sort: 3,
      kind: "muayene",
    });
  });

  test("every preset input is checked", () => {
    const { asset, arac, derslik } = setup();
    asset.plans.definePreset(arac.id, "bakim", {
      name: "Bakım",
      meterEvery: 10_000,
    });
    expect(
      refusal(() =>
        asset.plans.savePreset({
          id: null,
          typeId: arac.id,
          code: "BAKIM",
          name: "",
          kind: "k".repeat(41),
          interval: { unit: "week" as "day", every: 0 },
          reminderDays: 366,
          asOf: "2026-02-30",
          note: "n".repeat(2001),
        })
      )
    ).toMatchObject({
      code: "INVALID",
      reason: "invalid",
      fields: [
        "code",
        "name",
        "kind",
        "interval.unit",
        "interval.every",
        "reminderDays",
        "asOf",
        "note",
      ],
    });
    expect(
      refusal(() =>
        asset.plans.savePreset({
          id: null,
          typeId: derslik.id,
          code: "c".repeat(65),
          name: "Sayaç",
          meterEvery: 100,
        })
      ).fields
    ).toEqual(["code", "meterEvery"]);
    expect(
      refusal(() =>
        asset.plans.savePreset({
          id: null,
          typeId: derslik.id,
          code: "",
          name: "Boş",
        })
      ).fields
    ).toEqual(["code", "interval"]);
    expect(
      refusal(() =>
        asset.plans.definePreset(derslik.id, "", { name: "x", meterEvery: 1 })
      ).fields
    ).toEqual(["code", "meterEvery"]);
    const id = asset.plans.savePreset({
      id: null,
      typeId: derslik.id,
      code: "temizlik",
      name: "Temizlik",
      interval: { unit: "day", every: 7 },
    });
    expect(
      refusal(() =>
        asset.plans.savePreset({
          id,
          version: asset.plans.getPreset(id)!.version,
          typeId: arac.id,
          code: "temizlik",
          name: "Temizlik",
        })
      ).fields
    ).toEqual(["typeId"]);
    expect(
      refusal(() =>
        asset.plans.savePreset({
          id: null,
          typeId: ref(9) as AssetTypeId,
          code: "x",
          name: "x",
        })
      )
    ).toMatchObject({
      code: "NOT_FOUND",
      reason: "types.notFound",
      fields: ["typeId"],
    });
    expect(
      refusal(() =>
        asset.plans.definePreset(ref(9) as AssetTypeId, "x", { name: "x" })
      ).reason
    ).toBe("types.notFound");
    expect(
      refusal(() =>
        asset.plans.savePreset({
          id: ref(8) as never,
          typeId: derslik.id,
          code: "x",
          name: "x",
        })
      ).reason
    ).toBe("plans.presetNotFound");
    expect(
      refusal(() => asset.plans.removePreset(ref(8) as never, 1))
    ).toMatchObject({ code: "NOT_FOUND", reason: "plans.presetNotFound" });
  });
});

describe("plan rules", () => {
  test("S05: 12 months or 10.000 km, two readings 90 days apart: due by the meter, reminded 15 days before", () => {
    const { asset, car, clock } = setup();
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
    // More than 1.500 km a day is suspicious and is left out of the forecast.
    const wrong = asset.meters.post({
      objectId: car,
      at: "2026-11-12T06:30:00.000Z",
      value: 16_000,
    });
    expect(wrong.flag).toBe("fast");
    const plan = asset.plans.save({
      id: null,
      objectId: car,
      name: "Periyodik bakım",
      interval: { unit: "month", every: 12 },
      meterEvery: 10_000,
      startOn: "2026-08-14",
      startMeter: 10_000,
    });
    expect(asset.plans.get(plan, { today: "2026-11-12" })).toMatchObject({
      reminderDays: 15,
      status: "ok",
      state: {
        nextOn: "2027-08-14",
        nextMeter: 20_000,
        currentMeter: 13_000,
        usageDelta: 3000,
        usageDays: 90,
        forecastOn: "2027-06-10",
        dueOn: "2027-06-10",
        remindOn: "2027-05-26",
        meterDue: false,
      },
    });
    expect(asset.plans.due({ on: "2027-05-25" })).toEqual([]);
    clock.set("2027-05-26T07:00:00.000Z");
    expect(asset.plans.due().map((view) => [view.id, view.status])).toEqual([
      [plan, "upcoming"],
    ]);
  });

  test("an object's rules are listed by their names in Turkish order", () => {
    const { asset, car } = setup();
    for (const name of ["Yağ değişimi", "Çevre kontrolü", "Periyodik bakım"])
      asset.plans.save({
        id: null,
        objectId: car,
        name,
        interval: { unit: "month", every: 6 },
      });
    // Binary order would put "Çevre" after "Yağ".
    expect(asset.plans.list(car).map((view) => view.name)).toEqual([
      "Çevre kontrolü",
      "Periyodik bakım",
      "Yağ değişimi",
    ]);
  });
});
