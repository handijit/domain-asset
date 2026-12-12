import { describe, expect, test } from "vitest";

import { openAsset, refusal } from "../support/db";

const setup = () => {
  const opened = openAsset();
  const car = opened.asset.objects.save({
    id: null,
    typeId: opened.vehicleType().id,
    code: "34ABC123",
  });
  return { ...opened, car };
};

describe("a plan's own recurrence rule", () => {
  test("weekly on Monday: first on its start, after a Saturday completion the next Monday", () => {
    const { asset, car } = setup();
    const plan = asset.plans.save({
      id: null,
      objectId: car,
      name: "Haftalık kontrol",
      rule: {
        schema: 1,
        frequency: "weekly",
        start: "2026-11-02",
        weekdays: [1],
      },
      reminderDays: 0,
    });
    expect(asset.plans.get(plan, { today: "2026-11-02" })).toMatchObject({
      interval: null,
      rule: { frequency: "weekly", start: "2026-11-02", weekdays: [1] },
      startOn: "2026-11-02",
      status: "due",
      state: { nextOn: "2026-11-02", dueOn: "2026-11-02" },
    });
    asset.plans.complete({ ruleId: plan, doneOn: "2026-11-07" });
    expect(asset.plans.get(plan)?.state.nextOn).toBe("2026-11-09");
  });

  test("yearly counts from the completion; an ended rule has no next day", () => {
    const { asset, car } = setup();
    const plan = asset.plans.save({
      id: null,
      objectId: car,
      name: "Muayene",
      rule: { schema: 1, frequency: "yearly", start: "2026-03-15" },
      startOn: "2026-03-15",
      meterEvery: 10_000,
    });
    expect(asset.plans.get(plan)?.state.nextOn).toBe("2026-03-15");
    asset.plans.complete({ ruleId: plan, doneOn: "2026-04-20" });
    expect(asset.plans.get(plan)?.state.nextOn).toBe("2027-04-20");
    const ended = asset.plans.save({
      id: null,
      objectId: car,
      name: "Kampanya",
      rule: {
        schema: 1,
        frequency: "monthly",
        start: "2026-01-10",
        end: { until: "2026-06-30" },
      },
    });
    asset.plans.complete({ ruleId: ended, doneOn: "2026-06-20" });
    expect(asset.plans.get(ended)?.state).toMatchObject({
      nextOn: null,
      dueOn: null,
    });
  });

  test("an interval or a rule, never both; a change of kind replaces the stored one", () => {
    const { asset, car } = setup();
    const weekly = {
      schema: 1,
      frequency: "weekly",
      start: "2026-11-02",
    } as const;
    expect(
      refusal(() =>
        asset.plans.save({
          id: null,
          objectId: car,
          name: "İkisi",
          interval: { unit: "month", every: 6 },
          rule: weekly,
        })
      )
    ).toMatchObject({
      code: "INVALID",
      fields: ["rule"],
      message: "Tarih aralığı ya da tekrar kuralından yalnız birini girin.",
    });
    expect(
      refusal(() =>
        asset.plans.save({
          id: null,
          objectId: car,
          name: "Yanlış",
          rule: {
            schema: 1,
            frequency: "weekly",
            start: "2026-11-02",
            interval: 0,
          },
          startOn: "2026-11-03",
        })
      ).fields
    ).toEqual(["rule.interval"]);
    expect(
      refusal(() =>
        asset.plans.save({
          id: null,
          objectId: car,
          name: "Gün",
          rule: weekly,
          startOn: "2026-11-03",
        })
      ).fields
    ).toEqual(["startOn"]);
    expect(
      refusal(() =>
        asset.plans.save({
          id: null,
          objectId: car,
          name: "Sayaç",
          rule: { schema: 1, meter: "km", every: 1000, start: 0 } as never,
        })
      )
    ).toMatchObject({
      fields: ["rule"],
      message:
        "Tekrar kuralı bir takvim kuralı olmalı; sayaç aralığını ayrıca girin.",
    });
    expect(
      refusal(() =>
        asset.plans.save({
          id: null,
          objectId: car,
          name: "Metin",
          rule: "her pazartesi" as never,
        })
      ).fields
    ).toEqual(["rule"]);
    const plan = asset.plans.save({
      id: null,
      objectId: car,
      name: "Bakım",
      interval: { unit: "month", every: 6 },
      startOn: "2026-05-01",
    });
    const version = () => asset.plans.get(plan)!.version;
    asset.plans.save({
      id: plan,
      version: version(),
      objectId: car,
      name: "Bakım",
      rule: weekly,
    });
    expect(asset.plans.get(plan)).toMatchObject({
      interval: null,
      rule: weekly,
      startOn: "2026-11-02",
    });
    // A change that leaves both out keeps the rule.
    asset.plans.save({
      id: plan,
      version: version(),
      objectId: car,
      name: "Bakım 2",
    });
    expect(asset.plans.get(plan)?.rule).toEqual(weekly);
    asset.plans.save({
      id: plan,
      version: version(),
      objectId: car,
      name: "Bakım",
      interval: { unit: "day", every: 30 },
    });
    expect(asset.plans.get(plan)).toMatchObject({
      interval: { unit: "day", every: 30 },
      rule: null,
      startOn: "2026-11-02",
    });
  });
});

describe("the optimistic lock", () => {
  test("an update without the version read is refused on `version` (ORTAK §3)", () => {
    const { asset, car, vehicleType } = setup();
    const arac = vehicleType();
    const plan = asset.plans.save({
      id: null,
      objectId: car,
      name: "Bakım",
      interval: { unit: "month", every: 6 },
    });
    const owner = asset.ownership.save({
      id: null,
      objectId: car,
      role: "owner",
      party: { id: "0193a3c4-7e21-7a3b-9c4d-000000000001" },
      fromDate: "2026-01-01",
    });
    const preset = asset.plans.savePreset({
      id: null,
      typeId: arac.id,
      code: "bakim",
      name: "Bakım",
      meterEvery: 10_000,
    });
    const item = asset.countable.save({
      id: null,
      kind: "alet",
      code: "B",
      count: 1,
    });
    const missing = [
      () => asset.objects.save({ id: car, typeId: arac.id, code: "34ABC123" }),
      () => asset.objectTypes.save({ id: arac.id, code: "arac", name: "Araç" }),
      () => asset.plans.save({ id: plan, objectId: car, name: "Bakım" }),
      () =>
        asset.ownership.save({
          id: owner,
          objectId: car,
          role: "owner",
          party: { id: "0193a3c4-7e21-7a3b-9c4d-000000000001" },
          fromDate: "2026-01-01",
        }),
      () =>
        asset.plans.savePreset({
          id: preset,
          typeId: arac.id,
          code: "bakim",
          name: "Bakım",
        }),
      () =>
        asset.countable.save({ id: item, kind: "alet", code: "B", count: 2 }),
    ];
    for (const call of missing)
      expect(refusal(call)).toEqual({
        code: "INVALID",
        reason: "common.versionRequired",
        fields: ["version"],
        message:
          "Kaydın okunduğu sürüm eksik. Kaydı yeniden açıp değişikliği tekrar yapın.",
      });
    // With a stale version: data's VERSION_CONFLICT.
    asset.objects.save({
      id: car,
      version: 1,
      typeId: arac.id,
      code: "34ABC123",
      name: "Servis aracı",
    });
    expect(
      refusal(() =>
        asset.objects.save({
          id: car,
          version: 1,
          typeId: arac.id,
          code: "34ABC123",
        })
      ).code
    ).toBe("VERSION_CONFLICT");
  });
});
