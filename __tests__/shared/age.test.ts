import { describe, expect, test } from "vitest";

import {
  addMonths,
  ageOn,
  ASSET_REFUSAL_CODES,
  ASSET_TEXTS,
  assetError,
  fullMonthsBetween,
  isPlanRegion,
  monthsWindow,
  PLAN_SCALE,
} from "../../lib/index";
import type { AssetRefusal } from "../../lib/index";

describe("an object's age", () => {
  test("months keep the day of the month, or the month's last day", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonths("2026-03-15", -15)).toBe("2024-12-15");
    expect(addMonths("0001-01-01", 11)).toBe("0001-12-01");
  });

  test("full months: none backwards, 29 February to 28 February is a year", () => {
    expect(fullMonthsBetween("2026-05-10", "2026-05-10")).toBe(0);
    expect(fullMonthsBetween("2026-05-10", "2026-01-01")).toBe(0);
    expect(fullMonthsBetween("2024-02-29", "2025-02-28")).toBe(12);
    expect(fullMonthsBetween("2026-01-31", "2026-02-27")).toBe(0);
    expect(fullMonthsBetween("2026-01-15", "2026-03-15")).toBe(2);
  });

  test("an age in years, months and days; nothing before the day in service", () => {
    expect(ageOn("2020-11-12", "2026-11-12")).toEqual({
      years: 6,
      months: 72,
      days: 2191,
    });
    expect(ageOn("2026-11-12", "2026-01-01")).toEqual({
      years: 0,
      months: 0,
      days: 0,
    });
    expect(monthsWindow("2026-11-12", 24)).toEqual({
      from: "2024-11-13",
      to: "2026-11-12",
    });
  });
});

describe("a floor plan region", () => {
  test("3 to 64 corners of whole numbers from 0 to the scale", () => {
    const corner = [PLAN_SCALE, 0] as const;
    expect(isPlanRegion({ points: [corner, corner, corner] })).toBe(true);
    expect(isPlanRegion({ points: [corner, corner] })).toBe(false);
    expect(isPlanRegion({ points: Array(65).fill(corner) })).toBe(false);
    expect(isPlanRegion({ points: [corner, corner, [0, 0, 0]] })).toBe(false);
    expect(isPlanRegion({ points: [corner, corner, [0, 0.5]] })).toBe(false);
    expect(isPlanRegion({ points: [corner, corner, [-1, 0]] })).toBe(false);
    expect(
      isPlanRegion({ points: [corner, corner, [0, PLAN_SCALE + 1]] })
    ).toBe(false);
    expect(isPlanRegion({ points: [corner, corner, "x"] })).toBe(false);
    expect(isPlanRegion({ points: "x" })).toBe(false);
    expect(isPlanRegion(null)).toBe(false);
  });
});

describe("refusals", () => {
  test("every refusal but `invalid` has its sentence, and its code is one of ORTAK §10", () => {
    for (const reason of Object.keys(ASSET_REFUSAL_CODES) as AssetRefusal[]) {
      if (reason === "invalid") continue;
      const error = assetError(ASSET_TEXTS, reason, {
        values: {
          max: 9,
          label: "Plaka",
          role: "malik",
          keys: "renk",
          name: "101",
          capacity: 1,
          taken: 1,
        },
      });
      expect(error.message.length, reason).toBeGreaterThan(5);
      expect(error.message).not.toContain("{");
      expect(error.details).toEqual({ reason });
      expect(error.fields).toEqual([]);
    }
    expect(new Set(Object.values(ASSET_REFUSAL_CODES))).toEqual(
      new Set(["INVALID", "NOT_FOUND", "CONFLICT", "WRONG_STATUS", "BLOCKED"])
    );
    expect(
      assetError(ASSET_TEXTS, "objects.removeRefused", {
        message: "Açık iş emri var.",
        field: "id",
      })
    ).toMatchObject({
      message: "Açık iş emri var.",
      code: "BLOCKED",
      fields: [{ field: "id", message: "Açık iş emri var." }],
    });
  });
});
