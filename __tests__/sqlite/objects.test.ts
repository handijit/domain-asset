import { describe, expect, test } from "vitest";

import { isAssetError } from "../../lib/index";
import { vehicleTypeSchema } from "../../lib/testing";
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

describe("objects", () => {
  test("a first save undone after its words were indexed leaves the next one working", () => {
    // Regression: the search index's temporary table was made once and then trusted; the first
    // write rolled back took it with it, and every later save failed.
    let refuse = true;
    const { asset, classroomType } = openAsset({
      onEvent: (event) => {
        if (refuse && event.type === "asset.object.saved") {
          refuse = false;
          throw new Error("hook refused");
        }
      },
    });
    const derslik = classroomType();
    expect(() =>
      asset.objects.save({ id: null, typeId: derslik.id, code: "D-1" })
    ).toThrow("hook refused");
    asset.objects.save({ id: null, typeId: derslik.id, code: "D-2" });
    expect(asset.objects.list({ query: "d-2" }).rows).toHaveLength(1);
  });

  test("devices without an identity are saved apart and match nothing", () => {
    const { asset } = openAsset();
    const device = asset.objectTypes.define("cihaz", {
      name: "Cihaz",
      identity: {
        code: { label: "Seri no", compact: true, optional: true },
        second: { label: "IMEI", unique: true },
      },
    });
    const save = (code: string, secondCode: string | null = null) =>
      asset.objects.save({ id: null, typeId: device.id, code, secondCode });
    const first = save("yok", "yok");
    const second = save("", "bilinmiyor");
    const third = save("Seri no yok");
    for (const id of [first, second, third])
      expect(asset.objects.get(id)).toMatchObject({
        code: "",
        secondCode: null,
      });
    expect(asset.objects.list({}).rows).toHaveLength(3);
    expect(asset.objects.lookup("yok")).toEqual([]);
    // A number read later is written on it, and is unique as any other.
    asset.objects.save({
      id: first,
      version: asset.objects.get(first)!.version,
      typeId: device.id,
      code: "sn 1",
    });
    expect(asset.objects.lookup("SN1")).toEqual([first]);
    expect(refusal(() => save("SN1")).fields).toEqual([
      expect.objectContaining({ field: "code" }),
    ]);
  });

  test("a vehicle keeps its plate and chassis without spaces and is found by either", () => {
    const { asset, vehicleType, log } = openAsset();
    const arac = vehicleType();
    const id = asset.objects.save({
      id: null,
      typeId: arac.id,
      code: "34 abc 123",
      secondCode: "wvw zzz 1jz 3w386752",
      name: "Golf",
      branchId: ref(7),
      place: { type: "party.location", id: ref(8) },
      note: "Arka kapı",
    });
    const car = asset.objects.get(id)!;
    expect(car).toMatchObject({
      code: "34ABC123",
      secondCode: "WVWZZZ1JZ3W386752",
      name: "Golf",
      status: "active",
      branchId: ref(7),
      place: { type: "party.location", id: ref(8) },
      capacity: null,
      labelCode: null,
      note: "Arka kapı",
      fieldRevision: 1,
      custom: {},
      typeCode: "arac",
      typeName: "Araç",
      parentName: null,
      path: [],
      owner: null,
      tenant: null,
      lastReading: null,
      fields: [],
    });
    expect(car.type.id).toBe(arac.id);
    expect(asset.objects.lookup("34 ABC 123")).toEqual([id]);
    expect(asset.objects.lookup("wvwzzz1jz3w386752")).toEqual([id]);
    expect(asset.objects.lookup(" ")).toEqual([]);
    expect(asset.objects.search("gol")).toEqual([id]);
    expect(asset.objects.search("  ")).toBeNull();
    expect(log.of("asset.object.saved")).toEqual([
      { type: "asset.object.saved", objectId: id, isNew: true },
    ]);
  });

  test("identity rules: required, unique within the type, the second when the type says so", () => {
    const { asset, vehicleType, classroomType } = openAsset();
    const arac = vehicleType();
    const derslik = classroomType();
    asset.objects.save({
      id: null,
      typeId: arac.id,
      code: "34ABC123",
      secondCode: "S1",
    });
    const taken = refusal(() =>
      asset.objects.save({
        id: null,
        typeId: arac.id,
        code: "34 abc 123",
        secondCode: "s 1",
      })
    );
    expect(taken.fields).toEqual([
      { field: "code", message: "Bu Plaka başka bir nesnede kayıtlı." },
      { field: "secondCode", message: "Bu Şasi no başka bir nesnede kayıtlı." },
    ]);
    // Another type may hold the same code.
    expect(
      asset.objects.save({ id: null, typeId: derslik.id, code: "34ABC123" })
    ).toBeTruthy();
    expect(
      refusal(() =>
        asset.objects.save({ id: null, typeId: derslik.id, code: "  " })
      ).fields
    ).toEqual([{ field: "code", message: "Derslik no alanını doldurun." }]);
    expect(
      refusal(() =>
        asset.objects.save({
          id: null,
          typeId: derslik.id,
          code: "x".repeat(65),
        })
      ).fields[0]?.message
    ).toBe("Derslik no en çok 64 karakter olabilir.");
    // A type without a second identity keeps none.
    const room = asset.objects.save({
      id: null,
      typeId: derslik.id,
      code: "D-101",
      secondCode: "ignored",
    });
    expect(asset.objects.get(room)?.secondCode).toBeNull();
    // A required second identity.
    const kombi = asset.objectTypes.save({
      id: null,
      code: "kombi",
      name: "Kombi",
      identity: { second: { label: "Model", required: true } },
    });
    expect(
      refusal(() => asset.objects.save({ id: null, typeId: kombi, code: "K1" }))
        .fields
    ).toEqual([{ field: "secondCode", message: "Model alanını doldurun." }]);
    // Not unique: two kombis may share a model.
    asset.objects.save({
      id: null,
      typeId: kombi,
      code: "K1",
      secondCode: "M",
    });
    asset.objects.save({
      id: null,
      typeId: kombi,
      code: "K2",
      secondCode: "M",
    });
  });

  test("every other field is checked and named", () => {
    const { asset, classroomType } = openAsset();
    const derslik = classroomType();
    const error = refusal(() =>
      asset.objects.save({
        id: null,
        typeId: derslik.id,
        code: "D1",
        name: "n".repeat(201),
        status: "lost" as never,
        branchId: "şube",
        capacity: -1,
        place: { type: "Bad", id: ref(1) },
        note: "x".repeat(2001),
        parentId: ref(99),
      })
    );
    expect(error.fields.map((issue) => issue.field)).toEqual([
      "name",
      "status",
      "branchId",
      "capacity",
      "place",
      "note",
      "parentId",
    ]);
    expect(
      refusal(() =>
        asset.objects.save({ id: null, typeId: ref(1), code: "D1" })
      ).fields
    ).toEqual([{ field: "typeId", message: "Nesnenin türünü seçin." }]);
    expect(
      refusal(() =>
        asset.objects.save({ id: ref(1), typeId: derslik.id, code: "D1" })
      ).code
    ).toBe("NOT_FOUND");
  });

  test("the type of a saved object stays; an update keeps the status it had", () => {
    const { asset, classroomType, vehicleType } = openAsset();
    const derslik = classroomType();
    const arac = vehicleType();
    const room = asset.objects.save({
      id: null,
      typeId: derslik.id,
      code: "D1",
      status: "inactive",
    });
    expect(
      refusal(() =>
        asset.objects.save({
          id: room,
          version: asset.objects.get(room)!.version,
          typeId: arac.id,
          code: "D1",
        })
      ).fields
    ).toEqual([
      { field: "typeId", message: "Kaydedilmiş nesnenin türü değiştirilemez." },
    ]);
    asset.objects.save({
      id: room,
      version: asset.objects.get(room)!.version,
      typeId: derslik.id,
      code: "D1",
      name: "Büyük salon",
    });
    expect(asset.objects.get(room)).toMatchObject({
      status: "inactive",
      name: "Büyük salon",
    });
    // A stale version is data's conflict.
    expect(() =>
      asset.objects.save({
        id: room,
        version: 1,
        typeId: derslik.id,
        code: "D1",
      })
    ).toThrow(expect.objectContaining({ code: "VERSION_CONFLICT" }));
  });

  test("custom values are checked against the type's fields, kept when absent, unique within the type", () => {
    const { asset } = openAsset();
    const arac = asset.objectTypes.define(
      "arac",
      vehicleTypeSchema({
        fields: [
          { key: "marka", label: "Marka", type: "text", required: true },
          {
            key: "ruhsat",
            label: "Ruhsat no",
            type: "text",
            config: { unique: true },
          },
        ],
      })
    );
    expect(
      refusal(() =>
        asset.objects.save({ id: null, typeId: arac.id, code: "06A1" })
      ).fields
    ).toEqual([
      { field: "custom.marka", message: expect.stringContaining("Marka") },
    ]);
    const id = asset.objects.save({
      id: null,
      typeId: arac.id,
      code: "06A1",
      custom: { marka: "Renault", ruhsat: "AB 123" },
    });
    expect(asset.objects.get(id)?.custom).toEqual({
      marka: "Renault",
      ruhsat: "AB 123",
    });
    expect(asset.objects.search("renault")).toEqual([id]);
    // Absent custom values keep the stored ones.
    asset.objects.save({
      id,
      version: asset.objects.get(id)!.version,
      typeId: arac.id,
      code: "06A1",
      name: "Clio",
    });
    expect(asset.objects.get(id)?.custom).toEqual({
      marka: "Renault",
      ruhsat: "AB 123",
    });
    expect(
      refusal(() =>
        asset.objects.save({
          id: null,
          typeId: arac.id,
          code: "06A2",
          custom: { marka: "Fiat", ruhsat: "ab 123" },
        })
      ).fields
    ).toEqual([
      { field: "custom.ruhsat", message: expect.stringContaining("Ruhsat no") },
    ]);
  });

  test("the tree: parents, path, children, moves and no cycle", () => {
    const { asset, classroomType } = openAsset();
    const derslik = classroomType();
    const blok = asset.objectTypes.save({
      id: null,
      code: "blok",
      name: "Blok",
    });
    const a = asset.objects.save({
      id: null,
      typeId: blok,
      code: "A",
      name: "A Blok",
    });
    const b = asset.objects.save({ id: null, typeId: blok, code: "B" });
    const r1 = asset.objects.save({
      id: null,
      typeId: derslik.id,
      code: "101",
      parentId: a,
    });
    const r2 = asset.objects.save({
      id: null,
      typeId: derslik.id,
      code: "102",
      parentId: r1,
    });
    const detail = asset.objects.get(r2)!;
    expect(detail.path).toEqual([
      { id: a, name: "A Blok" },
      { id: r1, name: "101" },
    ]);
    expect(detail.parentName).toBe("");
    expect(
      asset.objects.list({ parentId: a }).rows.map((row) => row.id)
    ).toEqual([r1]);
    expect(
      asset.objects.list({ parentId: null }).rows.map((row) => row.code)
    ).toEqual(["A", "B"]);
    const tree = asset.objects.tree();
    expect(tree.map((node) => node.row.code)).toEqual(["A", "B"]);
    expect(tree[0]?.children[0]?.children[0]?.row.id).toBe(r2);
    expect(
      asset.objects.tree({ rootId: r1 }).map((node) => node.row.id)
    ).toEqual([r1]);
    // No cycle, by save or by move.
    expect(
      refusal(() =>
        asset.objects.save({
          id: a,
          version: asset.objects.get(a)!.version,
          typeId: blok,
          code: "A",
          parentId: r2,
        })
      ).fields
    ).toEqual([
      {
        field: "parentId",
        message: "Bir nesne kendi alt nesnesinin altına taşınamaz.",
      },
    ]);
    expect(refusal(() => asset.objects.move(a, 1, r2)).message).toBe(
      "Bir nesne kendi alt nesnesinin altına taşınamaz."
    );
    expect(refusal(() => asset.objects.move(a, 1, ref(5))).code).toBe(
      "INVALID"
    );
    asset.objects.move(r1, asset.objects.get(r1)!.version, b);
    expect(asset.objects.get(r2)?.path.map((item) => item.id)).toEqual([b, r1]);
    asset.objects.move(r1, asset.objects.get(r1)!.version, null);
    expect(asset.objects.get(r1)?.parentId).toBeNull();
    expect(refusal(() => asset.objects.move(ref(5), 1, null)).code).toBe(
      "NOT_FOUND"
    );
  });

  test("remove: refused with live children or by an engine's hook; the history stays", () => {
    const { asset, classroomType, log } = openAsset();
    const derslik = classroomType();
    const top = asset.objects.save({ id: null, typeId: derslik.id, code: "T" });
    const child = asset.objects.save({
      id: null,
      typeId: derslik.id,
      code: "C",
      parentId: top,
    });
    expect(
      refusal(() => asset.objects.remove(top, asset.objects.get(top)!.version))
        .code
    ).toBe("BLOCKED");
    log.refuse({
      type: "asset.object.removing",
      when: (event) => "objectId" in event && event.objectId === child,
      message: "Açık iş emri var.",
    });
    const vetoed = refusal(() =>
      asset.objects.remove(child, asset.objects.get(child)!.version)
    );
    expect(vetoed.message).toBe("Açık iş emri var.");
    expect(vetoed.code).toBe("BLOCKED");
    expect(vetoed.details).toEqual({ reason: "objects.removeRefused" });
    asset.objects.move(child, asset.objects.get(child)!.version, null);
    asset.objects.remove(top, asset.objects.get(top)!.version);
    expect(asset.objects.get(top)).toBeNull();
    expect(asset.objects.search("T")).toEqual([]);
    expect(log.of("asset.object.removed")).toEqual([
      { type: "asset.object.removed", objectId: top },
    ]);
    expect(refusal(() => asset.objects.remove(top, 9)).code).toBe("NOT_FOUND");
  });

  test("lists filter by type, status, branch and query, a page at a time", () => {
    const { asset, vehicleType, classroomType } = openAsset();
    const arac = vehicleType();
    const derslik = classroomType();
    const ids = ["34A1", "34A2", "34A3"].map((code, index) =>
      asset.objects.save({
        id: null,
        typeId: arac.id,
        code,
        name: `Araç ${code}`,
        branchId: index === 0 ? null : ref(index),
        status: index === 2 ? "retired" : "active",
      })
    );
    const room = asset.objects.save({
      id: null,
      typeId: derslik.id,
      code: "D1",
      name: "Işıklı oda",
    });
    expect(asset.objects.list().total).toBe(4);
    expect(
      asset.objects.list({ typeIds: [arac.id] }).rows.map((row) => row.id)
    ).toEqual(ids);
    expect(asset.objects.list({ typeIds: [] }).total).toBe(0);
    expect(
      asset.objects.list({ statuses: ["retired"] }).rows.map((row) => row.id)
    ).toEqual([ids[2]]);
    // A user limited to branch 1 sees its objects and those of no branch.
    expect(
      asset.objects.list({ branchIds: [ref(1)] }).rows.map((row) => row.code)
    ).toEqual(["34A1", "34A2", "D1"]);
    expect(asset.objects.list({ branchIds: [] }).total).toBe(2);
    const page = asset.objects.list({ limit: 2, offset: 1 });
    expect(page.total).toBe(4);
    expect(page.rows.map((row) => row.code)).toEqual(["34A2", "34A3"]);
    expect(
      asset.objects.list({ query: "ışık" }).rows.map((row) => row.id)
    ).toEqual([room]);
    expect(
      asset.objects.list({ query: "araç", limit: 1, offset: 1 })
    ).toMatchObject({
      total: 3,
      rows: [expect.objectContaining({ typeCode: "arac" })],
    });
    expect(asset.objects.list({ query: "yok" })).toEqual({
      rows: [],
      total: 0,
    });
    expect(
      asset.objects.list({ query: "34A1", typeIds: [derslik.id] }).total
    ).toBe(0);
    expect(asset.objects.list({ query: " " }).total).toBe(4);
    expect(
      asset.objects.tree({ branchIds: [ref(2)] }).map((node) => node.row.code)
    ).toEqual(["34A1", "34A3", "D1"]);
  });

  test("label codes: given once from the file's series, again only when asked", () => {
    const { asset, classroomType } = openAsset();
    const derslik = classroomType();
    const a = asset.objects.save({ id: null, typeId: derslik.id, code: "A" });
    const b = asset.objects.save({ id: null, typeId: derslik.id, code: "B" });
    expect(asset.objects.assignLabels([a, b])).toEqual([
      { id: a, labelCode: "ET000001" },
      { id: b, labelCode: "ET000002" },
    ]);
    expect(asset.objects.assignLabels([a])).toEqual([
      { id: a, labelCode: "ET000001" },
    ]);
    expect(
      asset.objects.assignLabels([a], {
        overwrite: true,
        prefix: "D",
        width: 3,
      })
    ).toEqual([{ id: a, labelCode: "D003" }]);
    expect(asset.objects.lookup("d003")).toEqual([a]);
    expect(asset.objects.get(b)?.labelCode).toBe("ET000002");
    expect(
      refusal(() => asset.objects.assignLabels([a], { prefix: "e-t" })).code
    ).toBe("INVALID");
    expect(
      refusal(() =>
        asset.objects.assignLabels(Array.from({ length: 10_001 }, () => a))
      ).message
    ).toBe("Bir seferde en çok 10000 nesneye etiket kodu verilebilir.");
    expect(refusal(() => asset.objects.assignLabels([ref(4)])).code).toBe(
      "NOT_FOUND"
    );
  });

  test("a label code another object already holds is skipped", () => {
    const { asset, classroomType, db } = openAsset();
    const derslik = classroomType();
    const a = asset.objects.save({ id: null, typeId: derslik.id, code: "A" });
    const b = asset.objects.save({ id: null, typeId: derslik.id, code: "B" });
    // A row that came in a sync already holds the next number.
    db.prepare(
      "UPDATE asset_object SET label_code = 'ET000001', label_code_key = 'ET000001' WHERE id = ?"
    ).run(b);
    expect(asset.objects.assignLabels([a])).toEqual([
      { id: a, labelCode: "ET000002" },
    ]);
  });

  test("the derived owner and last reading show on the object", () => {
    const { asset, vehicleType } = openAsset();
    const arac = vehicleType();
    const car = asset.objects.save({
      id: null,
      typeId: arac.id,
      code: "34ABC123",
    });
    asset.ownership.save({
      id: null,
      objectId: car,
      role: "owner",
      party: { id: ref(1) },
      partyName: "Ayşe",
      fromDate: "2026-01-01",
    });
    asset.meters.post({ objectId: car, at: at(-1), value: 5000 });
    const detail = asset.objects.get(car)!;
    expect(detail.owner?.partyName).toBe("Ayşe");
    expect(detail.lastReading?.value).toBe(5000);
    expect(asset.objects.rebuildSearch()).toBe(1);
    expect(asset.objects.search("34ABC")).toEqual([car]);
  });

  test("many saved, saved again and taken out, without a rowid Node cannot report", () => {
    // Regression: a row taken out of the index left the connection's last rowid past 2^53, and
    // Node 26 threw "Value is too large to be represented as a JavaScript number".
    const { asset, classroomType } = openAsset();
    const type = classroomType();
    const OBJECTS = 200;
    const ids = Array.from({ length: OBJECTS }, (_, at) =>
      asset.objects.save({
        id: null,
        typeId: type.id,
        code: `D-${String(at)}`,
      })
    );
    for (const [at, id] of ids.entries())
      asset.objects.save({
        id,
        version: asset.objects.get(id)!.version,
        typeId: type.id,
        code: `D-${String(at + OBJECTS)}`,
      });
    expect(asset.objects.rebuildSearch()).toBe(OBJECTS);
    for (const id of ids)
      asset.objects.remove(id, asset.objects.get(id)!.version);
    expect(asset.objects.search("D")).toEqual([]);
  });
});
