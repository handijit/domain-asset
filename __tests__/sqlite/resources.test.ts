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

const enrolment = (n: number) => ({
  type: "membership.enrollment",
  id: ref(n),
});

describe("countable resources", () => {
  test("Kurs: eight machines in a hall, one out of service, for domain-scheduling", () => {
    const { asset, classroomType } = openAsset();
    const hall = asset.objects.save({
      id: null,
      typeId: classroomType().id,
      code: "S1",
      capacity: 20,
    });
    const id = asset.countable.save({
      id: null,
      objectId: hall,
      kind: "alet",
      code: "bisiklet",
      name: "Kondisyon bisikleti",
      count: 8,
      outOfService: 1,
      branchId: ref(1),
      note: "Salon 1",
    });
    expect(asset.countable.get(id)).toMatchObject({
      objectId: hall,
      kind: "alet",
      code: "bisiklet",
      count: 8,
      outOfService: 1,
      capacityEach: null,
      branchId: ref(1),
    });
    expect(asset.countable.availability(id)).toEqual({
      count: 8,
      outOfService: 1,
      available: 7,
      capacity: 7,
    });
    const lanes = asset.countable.save({
      id: null,
      kind: "kulvar",
      code: "K",
      count: 6,
      capacityEach: 6,
    });
    expect(asset.countable.availability(lanes)?.capacity).toBe(36);
    expect(asset.countable.list().map((item) => item.code)).toEqual([
      "bisiklet",
      "K",
    ]);
    expect(
      asset.countable.list({ objectId: hall }).map((item) => item.id)
    ).toEqual([id]);
    expect(
      asset.countable.list({ kind: "kulvar" }).map((item) => item.id)
    ).toEqual([lanes]);
    expect(
      asset.countable.list({ branchIds: [ref(2)] }).map((item) => item.id)
    ).toEqual([lanes]);
    // What a change leaves out keeps its stored value; null clears it.
    asset.countable.save({
      id,
      version: asset.countable.get(id)!.version,
      kind: "alet",
      code: "bisiklet",
      count: 9,
    });
    expect(asset.countable.get(id)).toMatchObject({
      count: 9,
      outOfService: 1,
      objectId: hall,
    });
    asset.countable.save({
      id,
      version: asset.countable.get(id)!.version,
      kind: "alet",
      code: "bisiklet",
      count: 9,
      outOfService: 0,
      objectId: null,
    });
    expect(asset.countable.get(id)).toMatchObject({
      outOfService: 0,
      objectId: null,
    });
    asset.countable.remove(lanes, asset.countable.get(lanes)!.version);
    expect(asset.countable.get(lanes)).toBeNull();
    expect(asset.countable.availability(lanes)).toBeNull();
    expect(refusal(() => asset.countable.remove(lanes, 9)).code).toBe(
      "NOT_FOUND"
    );
    expect(
      refusal(() =>
        asset.countable.save({
          id: lanes,
          version: 2,
          kind: "k",
          code: "K",
          count: 1,
        })
      ).code
    ).toBe("NOT_FOUND");
  });

  test("every input is checked; the code is unique among live resources", () => {
    const { asset } = openAsset();
    asset.countable.save({ id: null, kind: "alet", code: "Çubuk", count: 1 });
    const error = refusal(() =>
      asset.countable.save({
        id: null,
        objectId: ref(5),
        kind: "",
        code: "çubuk",
        name: "n".repeat(201),
        count: 2,
        outOfService: 3,
        capacityEach: 0,
        branchId: "b",
        note: "n".repeat(2001),
      })
    );
    expect(error.fields.map((issue) => issue.field)).toEqual([
      "objectId",
      "kind",
      "code",
      "name",
      "outOfService",
      "capacityEach",
      "branchId",
      "note",
    ]);
    expect(
      refusal(() =>
        asset.countable.save({
          id: null,
          kind: "k".repeat(41),
          code: "",
          count: -1,
        })
      ).fields.map((issue) => issue.field)
    ).toEqual(["kind", "code", "count"]);
    expect(
      refusal(() =>
        asset.countable.save({
          id: null,
          kind: "k",
          code: "x".repeat(65),
          count: 1,
        })
      ).fields[0]?.message
    ).toBe("Kaynak kodu en çok 64 karakter olabilir.");
  });
});

describe("occupancy and timed promises", () => {
  const setup = () => {
    const opened = openAsset();
    const yatak = opened.asset.objectTypes.save({
      id: null,
      code: "oda",
      name: "Oda",
    });
    const room = opened.asset.objects.save({
      id: null,
      typeId: yatak,
      code: "101",
      name: "Oda 101",
      capacity: 2,
    });
    return { ...opened, room, yatak };
  };

  test("a room of two takes a stay and a promise, then refuses a third", () => {
    const { asset, room, log } = setup();
    const stay = asset.occupancy.occupy({
      objectId: room,
      occupant: enrolment(1),
      occupantName: "Ali",
      fromDate: "2026-09-01",
    });
    const promise = asset.occupancy.promise({
      objectId: room,
      occupant: enrolment(2),
      fromDate: "2026-11-15",
      expiresAt: at(3),
    });
    expect(asset.occupancy.get(promise)).toMatchObject({
      kind: "promise",
      expiresAt: at(3),
      expired: false,
    });
    const full = refusal(() =>
      asset.occupancy.occupy({
        objectId: room,
        occupant: enrolment(3),
        fromDate: "2026-12-01",
      })
    );
    expect(full.code).toBe("BLOCKED");
    expect(full.message).toBe(
      "Oda 101 bu tarihlerde dolu: kapasite 2, dolu 2."
    );
    // Before the promise begins there is room.
    asset.occupancy.occupy({
      objectId: room,
      occupant: enrolment(4),
      fromDate: "2026-11-01",
      toDate: "2026-11-14",
    });
    expect(asset.occupancy.status(room, { on: "2026-11-12" })).toEqual({
      capacity: 2,
      occupied: 2,
      promised: 0,
      free: 0,
    });
    expect(asset.occupancy.status(room, { on: "2026-11-20" })).toEqual({
      capacity: 2,
      occupied: 1,
      promised: 1,
      free: 0,
    });
    expect(
      asset.occupancy.list(room, { on: "2026-11-20" }).map((row) => row.id)
    ).toEqual([stay, promise]);
    expect(asset.occupancy.list(room)).toHaveLength(3);
    expect(asset.occupancy.byOccupant(ref(1)).map((row) => row.id)).toEqual([
      stay,
    ]);
    expect(log.of("asset.occupancy.saved")).toHaveLength(3);
  });

  test("a promise lapses by itself; converted in time it becomes a stay", () => {
    const { asset, room, clock } = setup();
    const promise = asset.occupancy.promise({
      objectId: room,
      occupant: enrolment(1),
      fromDate: "2026-11-12",
      expiresAt: at(2),
    });
    const kept = asset.occupancy.promise({
      objectId: room,
      occupant: enrolment(2),
      fromDate: "2026-11-12",
      expiresAt: at(5),
    });
    clock.advanceDays(3);
    expect(asset.occupancy.get(promise)?.expired).toBe(true);
    expect(asset.occupancy.status(room).promised).toBe(1);
    expect(refusal(() => asset.occupancy.convert(promise, 1)).message).toBe(
      "Sözün süresi dolmuş; nesne serbest kaldı. Yeniden söz verin."
    );
    // The lapsed promise left room for someone else.
    const stay = asset.occupancy.occupy({
      objectId: room,
      occupant: enrolment(3),
      fromDate: "2026-11-15",
    });
    asset.occupancy.convert(kept, 1);
    expect(asset.occupancy.get(kept)).toMatchObject({
      kind: "stay",
      expiresAt: null,
      expired: false,
    });
    expect(refusal(() => asset.occupancy.convert(stay, 1)).message).toBe(
      "Yalnız söz verilmiş kayıt yerleşmeye çevrilir."
    );
  });

  test("end, extend within the capacity, cancel", () => {
    const { asset, room } = setup();
    const a = asset.occupancy.occupy({
      objectId: room,
      occupant: enrolment(1),
      fromDate: "2026-01-01",
      toDate: "2026-06-30",
    });
    asset.occupancy.occupy({
      objectId: room,
      occupant: enrolment(2),
      fromDate: "2026-07-01",
    });
    asset.occupancy.occupy({
      objectId: room,
      occupant: enrolment(3),
      fromDate: "2026-07-01",
    });
    expect(refusal(() => asset.occupancy.end(a, 1, "2026-07-31")).code).toBe(
      "BLOCKED"
    );
    asset.occupancy.end(a, 1, "2026-03-31");
    expect(asset.occupancy.get(a)?.toDate).toBe("2026-03-31");
    expect(
      refusal(() => asset.occupancy.end(a, 2, "2025-12-31")).fields
    ).toEqual([
      {
        field: "toDate",
        message: "Bitiş günü başlangıç gününden önce olamaz.",
      },
    ]);
    asset.occupancy.cancel(a, 2);
    expect(asset.occupancy.get(a)).toBeNull();
    expect(refusal(() => asset.occupancy.cancel(a, 3)).code).toBe("NOT_FOUND");
  });

  test("an object without a capacity holds one; its code names it when it has no name", () => {
    const { asset, yatak } = setup();
    const bed = asset.objects.save({ id: null, typeId: yatak, code: "Y-1" });
    asset.occupancy.occupy({
      objectId: bed,
      occupant: enrolment(1),
      fromDate: "2026-01-01",
    });
    expect(
      refusal(() =>
        asset.occupancy.occupy({
          objectId: bed,
          occupant: enrolment(2),
          fromDate: "2025-01-01",
        })
      ).message
    ).toBe("Y-1 bu tarihlerde dolu: kapasite 1, dolu 1.");
    expect(asset.occupancy.status(bed, { on: "2025-06-01" }).free).toBe(1);
    expect(refusal(() => asset.occupancy.status(ref(9))).code).toBe(
      "NOT_FOUND"
    );
  });

  test("every input is checked", () => {
    const { asset, room } = setup();
    const error = refusal(() =>
      asset.occupancy.promise({
        objectId: room,
        occupant: null as never,
        occupantName: "n".repeat(201),
        fromDate: "2026-02-10",
        toDate: "2026-02-01",
        expiresAt: at(400),
        note: "n".repeat(2001),
      })
    );
    expect(error.fields.map((issue) => issue.field)).toEqual([
      "occupant",
      "occupantName",
      "toDate",
      "expiresAt",
      "note",
    ]);
    expect(
      refusal(() =>
        asset.occupancy.promise({
          objectId: room,
          occupant: { type: "x", id: "y" },
          fromDate: "x",
          toDate: "y",
          expiresAt: "z",
        })
      ).fields.map((issue) => issue.field)
    ).toEqual(["occupant", "fromDate", "toDate", "expiresAt", "expiresAt"]);
    expect(
      refusal(() =>
        asset.occupancy.promise({
          objectId: room,
          occupant: enrolment(1),
          fromDate: "2026-01-01",
          expiresAt: at(-1),
        })
      ).fields
    ).toEqual([
      {
        field: "expiresAt",
        message: "Sözün bitişi şimdiden sonra ve en çok bir yıl içinde olmalı.",
      },
    ]);
    expect(
      refusal(() =>
        asset.occupancy.occupy({
          objectId: ref(9),
          occupant: enrolment(1),
          fromDate: "2026-01-01",
        })
      ).code
    ).toBe("NOT_FOUND");
    expect(
      refusal(() => asset.occupancy.end(ref(9), 1, "2026-01-01")).code
    ).toBe("NOT_FOUND");
    expect(refusal(() => asset.occupancy.convert(ref(9), 1)).code).toBe(
      "NOT_FOUND"
    );
  });
});
