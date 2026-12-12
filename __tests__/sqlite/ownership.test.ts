import { describe, expect, test } from "vitest";

import { isAssetError } from "../../lib/index";
import { openAsset, ref } from "../support/db";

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
  return { ...opened, car };
};

describe("the ownership history", () => {
  test("a transfer closes the old owner's row the day before the new one begins", () => {
    const { asset, car, log } = setup();
    const first = asset.ownership.save({
      id: null,
      objectId: car,
      role: "owner",
      party: { id: ref(1) },
      partyName: "Ayşe Yılmaz",
      fromDate: "2025-03-01",
    });
    const second = asset.ownership.save({
      id: null,
      objectId: car,
      role: "owner",
      party: { type: "party.account", id: ref(2) },
      partyName: "Ege Lojistik",
      second: { id: ref(3), role: "user" },
      secondName: "Mehmet (sürücü)",
      fromDate: "2026-06-15",
    });
    expect(asset.ownership.get(first)?.toDate).toBe("2026-06-14");
    expect(asset.ownership.get(second)).toMatchObject({
      role: "owner",
      party: { type: "party.account", id: ref(2) },
      second: { type: "party.account", id: ref(3), role: "user" },
      secondName: "Mehmet (sürücü)",
      fromDate: "2026-06-15",
      toDate: null,
      note: "",
    });
    expect(asset.ownership.current(car, { on: "2026-01-01" }).owner?.id).toBe(
      first
    );
    expect(asset.ownership.current(car).owner?.id).toBe(second);
    expect(asset.ownership.current(car).tenant).toBeNull();
    expect(asset.ownership.history(car).map((row) => row.id)).toEqual([
      second,
      first,
    ]);
    expect(asset.ownership.history(car, { role: "tenant" })).toEqual([]);
    expect(log.of("asset.ownership.saved")).toHaveLength(2);
    // The company's cars and the driver's: by either person.
    expect(asset.ownership.byParty(ref(3)).map((row) => row.id)).toEqual([
      second,
    ]);
    expect(asset.ownership.byParty(ref(1), { on: "2026-11-12" })).toEqual([]);
    expect(asset.ownership.byParty(ref(1)).map((row) => row.id)).toEqual([
      first,
    ]);
  });

  test("an owner and a tenant hold the same flat at once; two owners never overlap", () => {
    const { asset, car } = setup();
    asset.ownership.save({
      id: null,
      objectId: car,
      role: "owner",
      party: { id: ref(1) },
      fromDate: "2026-01-01",
      toDate: "2026-12-31",
    });
    const tenant = asset.ownership.save({
      id: null,
      objectId: car,
      role: "tenant",
      party: { id: ref(2) },
      fromDate: "2026-02-01",
    });
    expect(asset.ownership.current(car, { on: "2026-03-01" }).tenant?.id).toBe(
      tenant
    );
    const overlap = refusal(() =>
      asset.ownership.save({
        id: null,
        objectId: car,
        role: "owner",
        party: { id: ref(3) },
        fromDate: "2026-06-01",
        toDate: "2026-07-01",
      })
    );
    expect(overlap.code).toBe("CONFLICT");
    expect(overlap.message).toBe(
      "Bu tarihlerde nesnenin başka bir malik kaydı var. Önce o kaydın bitişini girin."
    );
    // An open row starting before a closed one does not close it: it overlaps.
    expect(
      refusal(() =>
        asset.ownership.save({
          id: null,
          objectId: car,
          role: "owner",
          party: { id: ref(3) },
          fromDate: "2025-06-01",
        })
      ).code
    ).toBe("CONFLICT");
    // After the closed one ends, a new open row is fine.
    asset.ownership.save({
      id: null,
      objectId: car,
      role: "owner",
      party: { id: ref(3) },
      fromDate: "2027-01-01",
    });
  });

  test("close, change and remove a row", () => {
    const { asset, car, vehicleType } = setup();
    const id = asset.ownership.save({
      id: null,
      objectId: car,
      role: "owner",
      party: { id: ref(1) },
      fromDate: "2026-01-01",
    });
    asset.ownership.close(id, 1, "2026-10-31");
    expect(asset.ownership.get(id)?.toDate).toBe("2026-10-31");
    expect(
      refusal(() => asset.ownership.close(id, 2, "2025-12-31")).fields
    ).toEqual([
      {
        field: "toDate",
        message: "Bitiş günü başlangıç gününden önce olamaz.",
      },
    ]);
    asset.ownership.save({
      id,
      version: asset.ownership.get(id)!.version,
      objectId: car,
      role: "owner",
      party: { id: ref(1) },
      fromDate: "2026-01-01",
      toDate: "2026-11-30",
      note: "Noter satışı",
    });
    expect(asset.ownership.get(id)).toMatchObject({
      toDate: "2026-11-30",
      note: "Noter satışı",
    });
    const other = vehicleType();
    const second = asset.objects.save({
      id: null,
      typeId: other.id,
      code: "06X1",
    });
    expect(
      refusal(() =>
        asset.ownership.save({
          id,
          version: asset.ownership.get(id)!.version,
          objectId: second,
          role: "owner",
          party: { id: ref(1) },
          fromDate: "2026-01-01",
        })
      ).fields
    ).toEqual([
      {
        field: "objectId",
        message: "Sahiplik kaydının nesnesi değiştirilemez.",
      },
    ]);
    asset.ownership.remove(id, asset.ownership.get(id)!.version);
    expect(asset.ownership.get(id)).toBeNull();
    expect(refusal(() => asset.ownership.remove(id, 9)).code).toBe("NOT_FOUND");
    expect(refusal(() => asset.ownership.close(id, 9, "2026-01-01")).code).toBe(
      "NOT_FOUND"
    );
  });

  test("every field is checked", () => {
    const { asset, car } = setup();
    const error = refusal(() =>
      asset.ownership.save({
        id: null,
        objectId: car,
        role: "lessee" as never,
        party: null as never,
        second: { id: "x", role: "boss" as never },
        partyName: "a".repeat(201),
        secondName: "b".repeat(201),
        note: "n".repeat(2001),
        fromDate: "2026-02-30",
        toDate: "2026-13-01",
      })
    );
    expect(error.fields.map((issue) => issue.field)).toEqual([
      "role",
      "party",
      "second",
      "partyName",
      "secondName",
      "note",
      "fromDate",
      "toDate",
    ]);
    expect(
      refusal(() =>
        asset.ownership.save({
          id: null,
          objectId: car,
          role: "owner",
          party: { id: ref(1) },
          second: { id: ref(2), role: "boss" as never },
          fromDate: "2026-02-01",
          toDate: "2026-01-01",
        })
      ).fields.map((issue) => issue.field)
    ).toEqual(["second.role", "toDate"]);
    expect(
      refusal(() =>
        asset.ownership.save({
          id: null,
          objectId: ref(9),
          role: "owner",
          party: { id: ref(1) },
          fromDate: "2026-01-01",
        })
      ).code
    ).toBe("NOT_FOUND");
    expect(
      refusal(() =>
        asset.ownership.save({
          id: ref(9),
          objectId: car,
          role: "owner",
          party: { id: ref(1) },
          fromDate: "2026-01-01",
        })
      ).code
    ).toBe("NOT_FOUND");
  });
});
