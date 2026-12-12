import { describe, expect, test } from "vitest";

import type { ObjectId, OccupancyId } from "../../lib/index";
import { createCustomFieldStore } from "@handijitcom/domain-custom-field/sqlite";

import { OBJECT_ENTITY } from "../../lib/index";
import { typeScope } from "../../lib/sqlite";
import { at, openAsset, ref, refusal } from "../support/db";

const enrolment = (n: number) => ({
  type: "membership.enrollment",
  id: ref(n),
});

describe("an object's age, place and status", () => {
  test("E7: the work order count of the last 24 months comes from the program's port", () => {
    const asked: unknown[] = [];
    const { asset, vehicleType } = openAsset({
      workOrderCount: (query) => {
        asked.push(query);
        return 3;
      },
    });
    const arac = vehicleType();
    const car = asset.objects.save({
      id: null,
      typeId: arac.id,
      code: "34ABC123",
      inServiceOn: "2024-02-29",
      status: "faulty",
    });
    expect(asset.objects.get(car)?.status).toBe("faulty");
    expect(asset.objects.age(car)).toEqual({
      objectId: car,
      on: "2026-11-12",
      inServiceOn: "2024-02-29",
      years: 2,
      months: 32,
      days: 987,
      workOrders: { from: "2024-11-13", to: "2026-11-12", count: 3 },
    });
    expect(asked).toEqual([
      { objectId: car, from: "2024-11-13", to: "2026-11-12" },
    ]);
    expect(
      asset.objects.age(car, { on: "2026-01-01", months: 6 })?.workOrders
    ).toEqual({ from: "2025-07-02", to: "2026-01-01", count: 3 });
    expect(
      refusal(() => asset.objects.age(car, { on: "x", months: 0 }))
    ).toMatchObject({ code: "INVALID", fields: ["on", "months"] });
    expect(asset.objects.age(ref(9) as ObjectId)).toBeNull();
    expect(
      refusal(() =>
        asset.objects.save({
          id: null,
          typeId: arac.id,
          code: "06ZZ1",
          inServiceOn: "2026-11-13",
          meterFactor: 0,
        })
      ).fields
    ).toEqual(["inServiceOn", "meterFactor"]);
  });

  test("without the port no count; a port that answers no whole number is a programmer's mistake", () => {
    const plain = openAsset();
    const room = plain.asset.objects.save({
      id: null,
      typeId: plain.classroomType().id,
      code: "D1",
    });
    expect(plain.asset.objects.age(room)).toMatchObject({
      inServiceOn: null,
      years: null,
      months: null,
      days: null,
      workOrders: { count: null },
    });
    const wrong = openAsset({ workOrderCount: () => -1 });
    const other = wrong.asset.objects.save({
      id: null,
      typeId: wrong.classroomType().id,
      code: "D1",
    });
    expect(() => wrong.asset.objects.age(other)).toThrow(TypeError);
  });

  test("list filters: a location's inventory, an age threshold", () => {
    const { asset, vehicleType } = openAsset();
    const arac = vehicleType();
    const place = { type: "party.location", id: ref(1) };
    const old = asset.objects.save({
      id: null,
      typeId: arac.id,
      code: "34A1",
      place,
      inServiceOn: "2015-05-01",
    });
    asset.objects.save({
      id: null,
      typeId: arac.id,
      code: "34A2",
      inServiceOn: "2025-05-01",
    });
    expect(
      asset.objects.list({ placeIds: [ref(1)] }).rows.map((row) => row.id)
    ).toEqual([old]);
    expect(asset.objects.list({ placeIds: [] }).total).toBe(0);
    expect(
      asset.objects
        .list({ inServiceBefore: "2020-01-01" })
        .rows.map((r) => r.id)
    ).toEqual([old]);
  });

  test("a floor plan save places every region or none", () => {
    const { asset, classroomType, log } = openAsset();
    const derslik = classroomType();
    const floor = asset.objects.save({
      id: null,
      typeId: derslik.id,
      code: "K1",
    });
    const a = asset.objects.save({
      id: null,
      typeId: derslik.id,
      code: "101",
      parentId: floor,
      planRegion: {
        points: [
          [0, 0],
          [5000, 0],
          [5000, 5000],
        ],
      },
    });
    const b = asset.objects.save({
      id: null,
      typeId: derslik.id,
      code: "102",
      parentId: floor,
    });
    expect(asset.objects.get(a)?.planRegion?.points).toHaveLength(3);
    const region = {
      points: [
        [5000, 0],
        [10_000, 0],
        [10_000, 5000],
        [5000, 5000],
      ] as const,
    };
    const saved = log.of("asset.object.saved").length;
    expect(
      refusal(() =>
        asset.objects.placeOnPlan([
          { id: b, version: 1, region },
          { id: a, version: 1, region: { points: [[0, 0]] } },
        ])
      )
    ).toMatchObject({ code: "INVALID", fields: ["placements.1.region"] });
    expect(asset.objects.get(b)?.planRegion).toBeNull();
    // The lock: a place without the version read is refused.
    expect(
      refusal(() => asset.objects.placeOnPlan([{ id: b, region } as never]))
    ).toMatchObject({
      code: "INVALID",
      reason: "common.versionRequired",
      fields: ["version"],
    });
    asset.objects.placeOnPlan([
      { id: b, version: asset.objects.get(b)!.version, region },
      { id: a, version: asset.objects.get(a)!.version, region: null },
    ]);
    expect(asset.objects.get(b)?.planRegion).toEqual({
      points: region.points.map((point) => [...point]),
    });
    expect(asset.objects.get(a)?.planRegion).toBeNull();
    expect(log.of("asset.object.saved").length).toBe(saved + 2);
    // A save that leaves the region out keeps it.
    asset.objects.save({
      id: b,
      version: asset.objects.get(b)!.version,
      typeId: derslik.id,
      code: "102",
      name: "Oda",
    });
    expect(asset.objects.get(b)?.planRegion?.points).toHaveLength(4);
    expect(
      refusal(() =>
        asset.objects.placeOnPlan(
          Array.from({ length: 10_001 }, () => ({
            id: a,
            version: 1,
            region: null,
          }))
        )
      )
    ).toMatchObject({ code: "INVALID", reason: "objects.batch" });
    expect(
      refusal(() =>
        asset.objects.placeOnPlan([
          { id: ref(9) as ObjectId, version: 1, region },
        ])
      ).reason
    ).toBe("objects.notFound");
    expect(
      refusal(() =>
        asset.objects.save({
          id: null,
          typeId: derslik.id,
          code: "103",
          planRegion: { points: "x" } as never,
        })
      ).fields
    ).toEqual(["planRegion"]);
  });
});

describe("meter consumption", () => {
  test("back-to-back periods chain on the closing reading and add up to the whole range", () => {
    const { asset, vehicleType } = openAsset();
    const arac = vehicleType();
    const meter = asset.objects.save({
      id: null,
      typeId: arac.id,
      code: "SAYAC1",
      meterFactor: 25_000,
    });
    const none = asset.objects.save({ id: null, typeId: arac.id, code: "BOS" });
    const read = (day: string, value: number) =>
      asset.meters.post({ objectId: meter, at: `${day}T09:00:00.000Z`, value });
    read("2026-09-01", 1000);
    read("2026-10-01", 1600);
    read("2026-10-15", 1900);
    read("2026-11-01", 2200);
    const [october, noMeter] = asset.meters.consumption([meter, none], {
      from: "2026-10-01",
      to: "2026-10-31",
    });
    expect(october).toMatchObject({
      first: { value: 1000 },
      last: { value: 1900 },
      delta: 900,
      factor: 25_000,
      consumption: 22_500_000,
    });
    expect(noMeter).toMatchObject({
      first: null,
      last: null,
      delta: null,
      factor: 10_000,
      consumption: null,
    });
    const [november] = asset.meters.consumption([meter], {
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(november).toMatchObject({ first: { value: 1900 }, delta: 300 });
    // A period with only its first reading inside opens on it and has no use yet.
    const [september] = asset.meters.consumption([meter], {
      from: "2026-08-01",
      to: "2026-09-15",
    });
    expect(september).toMatchObject({
      first: { value: 1000 },
      last: null,
      delta: null,
    });
    expect(
      refusal(() =>
        asset.meters.consumption([meter], {
          from: "2026-10-31",
          to: "2026-10-01",
        })
      ).fields
    ).toEqual(["to"]);
    expect(
      refusal(() =>
        asset.meters.consumption(
          Array.from({ length: 10_001 }, () => meter),
          { from: "x", to: "2026-10-01" }
        )
      ).fields
    ).toEqual(["from", "objectIds"]);
    expect(
      refusal(() =>
        asset.meters.consumption([ref(9) as ObjectId], {
          from: "2026-10-01",
          to: "2026-10-31",
        })
      )
    ).toMatchObject({ code: "NOT_FOUND", fields: ["objectIds"] });
  });

  test("a use too large to count is refused; a meter replaced gives a negative use", () => {
    const { asset, vehicleType } = openAsset();
    const arac = asset.objectTypes.save({
      id: null,
      code: "sayac",
      name: "Sayaç",
      meterUnit: "reading",
    });
    void vehicleType;
    const big = asset.objects.save({
      id: null,
      typeId: arac,
      code: "B",
      meterFactor: 100_000_000,
    });
    asset.meters.post({ objectId: big, at: at(-20), value: 0 });
    asset.meters.post({ objectId: big, at: at(-10), value: 1_000_000_000_000 });
    expect(
      refusal(() =>
        asset.meters.consumption([big], {
          from: "2026-10-01",
          to: "2026-11-12",
        })
      )
    ).toMatchObject({
      code: "CONFLICT",
      reason: "meters.consumptionTooLarge",
      fields: ["objectIds"],
    });
    const replaced = asset.objects.save({ id: null, typeId: arac, code: "R" });
    asset.meters.post({ objectId: replaced, at: at(-20), value: 500 });
    const reset = asset.meters.post({
      objectId: replaced,
      at: at(-10),
      value: 20,
    });
    asset.meters.confirm(reset.id, "Sayaç değişti");
    expect(
      asset.meters.consumption([replaced], {
        from: "2026-10-01",
        to: "2026-11-12",
      })[0]
    ).toMatchObject({ delta: -480, consumption: -4_800_000 });
  });
});

describe("timed promises", () => {
  const setup = () => {
    const opened = openAsset();
    const derslik = opened.classroomType();
    const room = opened.asset.objects.save({
      id: null,
      typeId: derslik.id,
      code: "101",
      capacity: 1,
    });
    return { ...opened, derslik, room };
  };

  test("a promise lapses by itself, is listed, released once and told", () => {
    const { asset, room, clock, log, derslik } = setup();
    const application = { type: "leads.application", id: ref(40) };
    const promise = asset.occupancy.promise({
      objectId: room,
      occupant: enrolment(1),
      occupantName: "Ayşe",
      fromDate: "2026-11-20",
      expiresAt: at(2),
      source: application,
    });
    expect(asset.occupancy.bySource(ref(40)).map((row) => row.id)).toEqual([
      promise,
    ]);
    expect(asset.occupancy.expired()).toEqual([]);
    clock.advanceDays(3);
    expect(asset.occupancy.get(promise)?.expired).toBe(true);
    expect(asset.occupancy.expired({ objectIds: [] })).toEqual([]);
    expect(
      asset.occupancy.expired({ objectIds: [room] }).map((row) => row.id)
    ).toEqual([promise]);
    expect(
      refusal(() => asset.occupancy.expired({ at: at(30) })).fields
    ).toEqual(["at"]);
    expect(
      refusal(() => asset.occupancy.releaseExpired({ at: "x" })).fields
    ).toEqual(["at"]);
    expect(refusal(() => asset.occupancy.convert(promise, 1)).reason).toBe(
      "occupancy.expired"
    );
    const released = asset.occupancy.releaseExpired();
    expect(released).toHaveLength(1);
    expect(released[0]).toMatchObject({ id: promise, typeId: derslik.id });
    expect(log.of("asset.occupancy.released")).toHaveLength(1);
    expect(asset.occupancy.releaseExpired()).toEqual([]);
    // The room is free again.
    asset.occupancy.occupy({
      objectId: room,
      occupant: enrolment(2),
      fromDate: "2026-11-20",
    });
  });

  test("convert: the promise becomes the stay of its occupant, or of another, from a day", () => {
    const { asset, room } = setup();
    const promise = asset.occupancy.promise({
      objectId: room,
      occupant: enrolment(1),
      fromDate: "2026-11-20",
      toDate: "2026-12-31",
      expiresAt: at(5),
      source: { type: "leads.application", id: ref(41) },
    });
    expect(
      refusal(() =>
        asset.occupancy.convert(promise, 1, {
          occupant: { type: "x", id: "y" },
          occupantName: "n".repeat(201),
          fromDate: "2027-01-05",
        })
      ).fields
    ).toEqual(["occupant", "occupantName", "fromDate"]);
    asset.occupancy.convert(promise, 1, {
      occupant: enrolment(2),
      occupantName: "Mehmet",
      fromDate: "2026-11-25",
    });
    expect(asset.occupancy.get(promise)).toMatchObject({
      kind: "stay",
      expiresAt: null,
      occupant: enrolment(2),
      occupantName: "Mehmet",
      fromDate: "2026-11-25",
    });
    // The source stays for the application's history.
    expect(asset.occupancy.bySource(ref(41))).toHaveLength(1);
    expect(refusal(() => asset.occupancy.convert(promise, 2)).code).toBe(
      "WRONG_STATUS"
    );
    expect(
      refusal(() => asset.occupancy.convert(ref(9) as OccupancyId, 1)).reason
    ).toBe("occupancy.notFound");
  });

  test("a promise's deadline is after now and within a year; the grid shows how full each object is", () => {
    const { asset, room, derslik } = setup();
    expect(
      refusal(() =>
        asset.occupancy.promise({
          objectId: room,
          occupant: enrolment(1),
          fromDate: "2026-11-20",
          expiresAt: at(367),
        })
      ).fields
    ).toEqual(["expiresAt"]);
    expect(
      refusal(() =>
        asset.occupancy.promise({
          objectId: room,
          occupant: enrolment(1),
          fromDate: "2026-11-20",
          expiresAt: "dün",
        })
      ).fields
    ).toEqual(["expiresAt", "expiresAt"]);
    const big = asset.objects.save({
      id: null,
      typeId: derslik.id,
      code: "102",
      capacity: 3,
    });
    asset.occupancy.occupy({
      objectId: big,
      occupant: enrolment(1),
      fromDate: "2026-11-01",
      toDate: "2026-11-30",
    });
    asset.occupancy.occupy({
      objectId: big,
      occupant: enrolment(2),
      fromDate: "2026-11-01",
    });
    asset.occupancy.promise({
      objectId: big,
      occupant: enrolment(3),
      fromDate: "2026-11-10",
      toDate: "2026-11-20",
      expiresAt: at(1),
    });
    expect(asset.occupancy.statuses([room, big], { on: "2026-11-15" })).toEqual(
      [
        {
          objectId: room,
          capacity: 1,
          occupied: 0,
          promised: 0,
          free: 1,
          endsOn: null,
        },
        {
          objectId: big,
          capacity: 3,
          occupied: 2,
          promised: 1,
          free: 0,
          endsOn: "2026-11-20",
        },
      ]
    );
    expect(asset.occupancy.statuses([])).toEqual([]);
    expect(
      refusal(() =>
        asset.occupancy.statuses(Array.from({ length: 10_001 }, () => room))
      ).reason
    ).toBe("objects.batch");
    expect(
      refusal(() => asset.occupancy.statuses([room], { on: "x" })).fields
    ).toEqual(["on"]);
    expect(
      refusal(() => asset.occupancy.statuses([ref(9) as ObjectId])).reason
    ).toBe("objects.notFound");
  });
});

describe("the remaining rules", () => {
  test("a reading more than a day ahead, a factor without a meter, a value and an occupant missing", () => {
    const { asset, vehicleType, classroomType } = openAsset();
    const car = asset.objects.save({
      id: null,
      typeId: vehicleType().id,
      code: "34ABC123",
    });
    expect(
      refusal(() =>
        asset.meters.post({ objectId: car, at: at(2), value: null as never })
      ).fields
    ).toEqual(["value", "at"]);
    const derslik = classroomType();
    expect(
      refusal(() =>
        asset.objects.save({
          id: null,
          typeId: derslik.id,
          code: "D1",
          meterFactor: 20_000,
        })
      ).fields
    ).toEqual(["meterFactor"]);
    const room = asset.objects.save({
      id: null,
      typeId: derslik.id,
      code: "D1",
    });
    expect(
      refusal(() =>
        asset.occupancy.occupy({
          objectId: room,
          occupant: { id: ref(1) } as never,
          fromDate: "2026-11-12",
        })
      ).fields
    ).toEqual(["occupant"]);
    // An object without a capacity holds one.
    expect(asset.occupancy.statuses([room])[0]?.capacity).toBe(1);
  });

  test("an engine's veto without a sentence reads as the module's own", () => {
    const { asset, classroomType, log } = openAsset();
    const room = asset.objects.save({
      id: null,
      typeId: classroomType().id,
      code: "D1",
    });
    log.refuse({ type: "asset.object.removing", message: " " });
    expect(refusal(() => asset.objects.remove(room, 1))).toMatchObject({
      code: "BLOCKED",
      reason: "objects.removeRefused",
      message: "Bu nesne silinemez.",
    });
  });

  test("an ownership row overlapping an open one of its role is refused", () => {
    const { asset, vehicleType } = openAsset();
    const car = asset.objects.save({
      id: null,
      typeId: vehicleType().id,
      code: "34ABC123",
    });
    asset.ownership.save({
      id: null,
      objectId: car,
      role: "tenant",
      party: { id: ref(1) },
      fromDate: "2026-01-01",
    });
    expect(
      refusal(() =>
        asset.ownership.save({
          id: null,
          objectId: car,
          role: "tenant",
          party: { id: ref(2) },
          fromDate: "2026-03-01",
          toDate: "2026-03-31",
        })
      )
    ).toMatchObject({
      code: "CONFLICT",
      reason: "ownership.overlap",
      message:
        "Bu tarihlerde nesnenin başka bir kiracı kaydı var. Önce o kaydın bitişini girin.",
    });
  });

  test("the reminder list by branch and kind of work", () => {
    const { asset, vehicleType } = openAsset();
    const arac = vehicleType();
    const plan = (code: string, branchId: string | null, kind: string) => {
      const objectId = asset.objects.save({
        id: null,
        typeId: arac.id,
        code,
        branchId,
      });
      return asset.plans.save({
        id: null,
        objectId,
        name: kind,
        kind,
        interval: { unit: "day", every: 10 },
        startOn: "2026-10-01",
      });
    };
    const a = plan("34A1", ref(1), "kontrol");
    const b = plan("34A2", ref(2), "dolum");
    const c = plan("34A3", null, "kontrol");
    const ids = (query: Parameters<typeof asset.plans.due>[0]) =>
      asset.plans.due(query).map((view) => view.id);
    expect(ids({})).toEqual([a, b, c]);
    expect(ids({ branchIds: [ref(1)] })).toEqual([a, c]);
    expect(ids({ branchIds: [] })).toEqual([c]);
    expect(ids({ kinds: ["dolum"] })).toEqual([b]);
    expect(ids({ kinds: [] })).toEqual([]);
  });

  test("a type the user makes with a km meter is flagged above 1.500 km a day; revising a gone type is refused", () => {
    const { asset } = openAsset();
    const id = asset.objectTypes.save({
      id: null,
      code: "kamyon",
      name: "Kamyon",
      meterUnit: "km",
    });
    expect(asset.objectTypes.get(id)?.maxDailyIncrease).toBe(1500);
    expect(
      refusal(() => asset.objectTypes.revise(ref(9) as never))
    ).toMatchObject({ code: "NOT_FOUND", reason: "types.notFound" });
  });

  test("a field added in the custom field editor gives the type a new revision once", () => {
    const { asset, data, vehicleType, log } = openAsset();
    const arac = vehicleType();
    expect(asset.objectTypes.revise(arac.id)).toBe(1);
    createCustomFieldStore(data).installFields([
      {
        entity: OBJECT_ENTITY,
        scope: typeScope(arac.id),
        key: "renk",
        label: "Renk",
        type: "text",
      },
    ]);
    const saved = log.of("asset.type.saved").length;
    expect(asset.objectTypes.revise(arac.id)).toBe(2);
    expect(asset.objectTypes.revise(arac.id)).toBe(2);
    expect(log.of("asset.type.saved")).toHaveLength(saved + 1);
    expect(asset.objectTypes.revisions(arac.id).at(-1)?.fields).toMatchObject([
      { key: "renk", label: "Renk" },
    ]);
  });
});
