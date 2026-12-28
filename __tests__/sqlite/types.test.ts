import { describe, expect, test } from "vitest";

import { isAssetError } from "../../lib/index";
import { typeScope } from "../../lib/sqlite";
import { vehicleTypeSchema } from "../../lib/testing";
import { at, openAsset } from "../support/db";

const refusal = (work: () => unknown) => {
  try {
    work();
  } catch (error) {
    if (isAssetError(error)) return error;
    throw error;
  }
  throw new Error("expected a refusal");
};

describe("object types", () => {
  test("define installs a package type with its identity, meter and first revision, once", () => {
    const { asset, log } = openAsset();
    const arac = asset.objectTypes.define("arac", vehicleTypeSchema());
    expect(arac).toMatchObject({
      code: "arac",
      name: "Araç",
      identity: {
        code: { label: "Plaka", compact: true },
        second: {
          label: "Şasi no",
          compact: true,
          required: false,
          unique: true,
        },
      },
      meterUnit: "km",
      maxDailyIncrease: 1500,
      averageFactor: null,
      fieldRevision: 1,
      source: "package",
      sort: 0,
    });
    // Again at the next start: nothing changes, nothing is told.
    const again = asset.objectTypes.define(
      "ARAC",
      vehicleTypeSchema({ name: "Başka" })
    );
    expect(again).toEqual(arac);
    expect(log.of("asset.type.saved")).toHaveLength(1);
    expect(asset.objectTypes.getByCode("Arac")?.id).toBe(arac.id);
    expect(asset.objectTypes.getByCode("yok")).toBeNull();
    expect(asset.objectTypes.get(arac.id)?.code).toBe("arac");
    expect(asset.objectTypes.revisions(arac.id)).toEqual([
      expect.objectContaining({ revision: 1, fields: [], typeId: arac.id }),
    ]);
  });

  test("a type installed before takes from the package once that its code is optional", () => {
    const { asset, log } = openAsset();
    const schema = (optional?: boolean) => ({
      name: "Cihaz",
      identity: {
        code: {
          label: "Seri no",
          ...(optional === undefined ? {} : { optional }),
        },
      },
    });
    const old = asset.objectTypes.define("cihaz", schema());
    expect(old.identity.code).toEqual({ label: "Seri no", compact: false });
    const taken = asset.objectTypes.define("cihaz", schema(true));
    expect(taken.identity.code.optional).toBe(true);
    expect(log.of("asset.type.saved")).toHaveLength(2);
    // The user's own answer stands at the next start, and a save that leaves it out keeps it.
    asset.objectTypes.save({
      ...schema(false),
      id: old.id,
      version: taken.version,
      code: "cihaz",
    });
    const kept = asset.objectTypes.define("cihaz", schema(true));
    expect(kept.identity.code.optional).toBe(false);
    asset.objectTypes.save({
      id: old.id,
      version: kept.version,
      code: "cihaz",
      name: "Telefon",
    });
    expect(asset.objectTypes.get(old.id)?.identity.code.optional).toBe(false);
  });

  test("a type's fields are installed in its own scope and revise its schema", () => {
    const { asset, log } = openAsset();
    const arac = asset.objectTypes.define(
      "arac",
      vehicleTypeSchema({
        fields: [{ key: "marka", label: "Marka", type: "text" }],
      })
    );
    expect(arac.fieldRevision).toBe(1);
    expect(asset.objectTypes.fields(arac.id).map((field) => field.key)).toEqual(
      ["marka"]
    );
    expect(asset.objectTypes.fields(arac.id)[0]?.scope).toBe(
      typeScope(arac.id)
    );
    // A later program version adds a field: a second revision.
    const next = asset.objectTypes.define(
      "arac",
      vehicleTypeSchema({
        fields: [
          { key: "marka", label: "Marka", type: "text" },
          { key: "model_yili", label: "Model yılı", type: "number" },
        ],
      })
    );
    expect(next.fieldRevision).toBe(2);
    expect(
      asset.objectTypes.revisions(arac.id).map((item) => item.fields.length)
    ).toEqual([1, 2]);
    expect(log.of("asset.type.saved").map((event) => event.revised)).toEqual([
      true,
      true,
    ]);
  });

  test("define refuses a field the custom field store refuses, and a type without a name", () => {
    const { asset } = openAsset();
    expect(
      refusal(() =>
        asset.objectTypes.define("arac", {
          name: "Araç",
          fields: [{ key: "1bad", label: "Kötü", type: "text" }],
        })
      ).message
    ).toBe("Türün alanları kurulamadı: 1bad.");
    expect(
      refusal(() => asset.objectTypes.define("x", { name: " " })).fields
    ).toEqual([{ field: "name", message: "Nesne türünün adını yazın." }]);
    expect(asset.objectTypes.list()).toEqual([]);
  });

  test("revise takes a revision after the user changed the fields elsewhere", () => {
    const { asset, data } = openAsset();
    const derslik = asset.objectTypes.define("derslik", { name: "Derslik" });
    expect(asset.objectTypes.revise(derslik.id)).toBe(1);
    // The user adds a field in the custom field editor.
    const fields = asset.objectTypes.fields(derslik.id);
    expect(fields).toEqual([]);
    data.db.prepare("SELECT 1").get();
    asset.objectTypes.save({
      id: derslik.id,
      version: asset.objectTypes.get(derslik.id)!.version,
      code: "derslik",
      name: "Derslik",
      fields: [{ key: "projeksiyon", label: "Projeksiyon", type: "boolean" }],
    });
    expect(asset.objectTypes.get(derslik.id)?.fieldRevision).toBe(2);
    expect(asset.objectTypes.revise(derslik.id)).toBe(2);
    expect(() =>
      asset.objectTypes.revise("0193a3c4-7e21-7a3b-9c4d-000000000999")
    ).toThrow("Nesne türü bulunamadı");
  });

  test("save makes and changes a user type; the code stays unique among live types", () => {
    const { asset, log } = openAsset();
    const id = asset.objectTypes.save({
      id: null,
      code: "kombi",
      name: "Kombi",
      identity: {
        code: { label: "Seri no" },
        second: { label: "Model", required: true },
      },
      meterUnit: "hour",
      averageFactor: 5,
      sort: 3,
    });
    const kombi = asset.objectTypes.get(id)!;
    expect(kombi).toMatchObject({
      source: "user",
      meterUnit: "hour",
      maxDailyIncrease: null,
      averageFactor: 5,
      sort: 3,
      identity: {
        second: {
          label: "Model",
          required: true,
          unique: false,
          compact: false,
        },
      },
    });
    // What the input leaves out keeps its stored value.
    asset.objectTypes.save({
      id,
      version: asset.objectTypes.get(id)!.version,
      code: "kombi",
      name: "Kombi cihazı",
    });
    expect(asset.objectTypes.get(id)).toMatchObject({
      name: "Kombi cihazı",
      meterUnit: "hour",
      averageFactor: 5,
      sort: 3,
      identity: { code: { label: "Seri no" }, second: { label: "Model" } },
    });
    // An explicit null second identity removes it.
    asset.objectTypes.save({
      id,
      version: asset.objectTypes.get(id)!.version,
      code: "kombi",
      name: "Kombi",
      identity: { second: null },
    });
    expect(asset.objectTypes.get(id)?.identity.second).toBeNull();
    expect(log.of("asset.type.saved").map((event) => event.isNew)).toEqual([
      true,
      false,
      false,
    ]);
    expect(
      refusal(() =>
        asset.objectTypes.save({ id: null, code: "KOMBİ", name: "İkinci" })
      ).fields
    ).toEqual([
      {
        field: "code",
        message: "Bu kodla bir nesne türü var. Başka bir kod yazın.",
      },
    ]);
    expect(
      refusal(() =>
        asset.objectTypes.save({
          id: "0193a3c4-7e21-7a3b-9c4d-000000000999",
          code: "a",
          name: "a",
        })
      ).code
    ).toBe("NOT_FOUND");
  });

  test("save checks every setting and names each field", () => {
    const { asset } = openAsset();
    const error = refusal(() =>
      asset.objectTypes.save({
        id: null,
        code: "x".repeat(65),
        name: "",
        identity: {
          code: { label: " " },
          second: { label: "y".repeat(61) },
        },
        meterUnit: "mile" as never,
        maxDailyIncrease: 0,
        averageFactor: 1.5,
      })
    );
    expect(error.fields.map((issue) => issue.field)).toEqual([
      "code",
      "name",
      "identity.code.label",
      "identity.second.label",
      "meterUnit",
      "maxDailyIncrease",
      "averageFactor",
    ]);
    expect(error.fields[0]?.message).toBe(
      "Tür kodu en çok 64 karakter olabilir."
    );
    expect(error.fields[3]?.message).toBe(
      "Kimlik alanının adı en çok 60 karakter olabilir."
    );
    expect(error.fields[5]?.message).toBe(
      "Günlük artış sınırı 1 ile 1000000000 arasında bir tam sayı olmalı."
    );
    expect(
      refusal(() => asset.objectTypes.save({ id: null, code: " ", name: "a" }))
        .fields[0]?.message
    ).toBe("Nesne türünün kodunu yazın.");
  });

  test("the meter unit of a type with readings cannot change", () => {
    const { asset, vehicleType } = openAsset();
    const arac = vehicleType();
    const car = asset.objects.save({
      id: null,
      typeId: arac.id,
      code: "34ABC123",
    });
    asset.objectTypes.save({
      id: arac.id,
      version: asset.objectTypes.get(arac.id)!.version,
      code: "arac",
      name: "Araç",
      meterUnit: "km",
      maxDailyIncrease: 2000,
    });
    asset.meters.post({ objectId: car, at: at(0), value: 100 });
    expect(
      refusal(() =>
        asset.objectTypes.save({
          id: arac.id,
          version: asset.objectTypes.get(arac.id)!.version,
          code: "arac",
          name: "Araç",
          meterUnit: "hour",
        })
      ).fields
    ).toEqual([
      {
        field: "meterUnit",
        message:
          "Sayaç okuması girilmiş nesneleri olan türün sayaç birimi değiştirilemez.",
      },
    ]);
    expect(asset.objectTypes.get(arac.id)?.maxDailyIncrease).toBe(2000);
  });

  test("a type with live objects cannot be removed; an empty one can", () => {
    const { asset, vehicleType, classroomType } = openAsset();
    const arac = vehicleType();
    const derslik = classroomType();
    const car = asset.objects.save({
      id: null,
      typeId: arac.id,
      code: "34ABC123",
    });
    expect(
      refusal(() => asset.objectTypes.remove(arac.id, arac.version)).code
    ).toBe("BLOCKED");
    asset.objects.remove(car, asset.objects.get(car)!.version);
    asset.objectTypes.remove(arac.id, asset.objectTypes.get(arac.id)!.version);
    expect(asset.objectTypes.list().map((type) => type.code)).toEqual([
      "derslik",
    ]);
    expect(refusal(() => asset.objectTypes.remove(arac.id, 9)).code).toBe(
      "NOT_FOUND"
    );
    expect(asset.objectTypes.get(derslik.id)?.identity.code.label).toBe(
      "Derslik no"
    );
  });

  test("a damaged identity reads as the defaults", () => {
    const { asset, db } = openAsset();
    const derslik = asset.objectTypes.define("derslik", { name: "Derslik" });
    db.prepare(
      "UPDATE asset_type SET identity = 'null', meter_unit = NULL WHERE id = ?"
    ).run(derslik.id);
    expect(asset.objectTypes.get(derslik.id)?.identity).toEqual({
      code: { label: "Kod", compact: false },
      second: null,
    });
  });
});
