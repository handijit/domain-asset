import { describe, expect, test } from "vitest";

import {
  ASSET_TEXTS,
  AssetError,
  identityKey,
  invalidFields,
  isAssetError,
  isNoIdentity,
  judgeReading,
  lookupKeys,
  mergeAssetTexts,
  meterUsage,
  normalizeIdentity,
  planStateOf,
  planStatusOf,
  reviveAssetError,
} from "../../lib/index";
import type { JudgeInput, PlanStateInput } from "../../lib/index";

describe("identity values", () => {
  test("a compact identity loses its spaces and is upper-cased by the Turkish rule", () => {
    expect(normalizeIdentity("  34 abc   123 ", true)).toBe("34ABC123");
    expect(normalizeIdentity("ışık i", true)).toBe("IŞIKİ");
    expect(normalizeIdentity("  D -  101 ", false)).toBe("D - 101");
  });

  test("keys fold Turkish letters, and a lookup tries the text with and without spaces", () => {
    expect(identityKey("ışık")).toBe(identityKey("IŞIK"));
    expect(lookupKeys("34 abc 123")).toEqual(["34 ABC 123", "34ABC123"]);
    expect(lookupKeys("D101")).toEqual(["D101"]);
    expect(lookupKeys("   ")).toEqual([]);
  });
});

test("the words for no identity are told from a number", () => {
  for (const text of [
    "",
    " - ",
    "...",
    "yok",
    "YOK.",
    "Seri no yok",
    "IMEI yok",
    "bilinmiyor",
    "Şasi numarası okunmuyor",
  ])
    expect(isNoIdentity(text), text).toBe(true);
  for (const text of ["0", "34 YOK 34", "YOKOHAMA-1", "SN-1"])
    expect(isNoIdentity(text), text).toBe(false);
});

describe("the suspicious-reading rule", () => {
  const base: JudgeInput = {
    value: 11_000,
    at: "2026-11-12T07:00:00.000Z",
    previous: { at: "2026-11-11T07:00:00.000Z", value: 10_000 },
    next: null,
    maxDailyIncrease: 1500,
    averageFactor: null,
    usage: null,
  };

  test("a reading below the one before it goes backward", () => {
    expect(judgeReading({ ...base, value: 9_999 })).toBe("backward");
  });

  test("a reading above the one after it (entered late) is ahead", () => {
    expect(
      judgeReading({
        ...base,
        next: { at: "2026-11-13T07:00:00.000Z", value: 10_500 },
      })
    ).toBe("ahead");
  });

  test("more than the daily limit is fast; a day's limit holds for readings of the same day", () => {
    expect(judgeReading(base)).toBeNull();
    expect(judgeReading({ ...base, value: 11_500 })).toBeNull();
    expect(judgeReading({ ...base, value: 11_501 })).toBe("fast");
    expect(
      judgeReading({
        ...base,
        at: "2026-11-11T08:00:00.000Z",
        value: 11_500,
      })
    ).toBeNull();
    expect(
      judgeReading({ ...base, at: "2026-11-11T08:00:00.000Z", value: 11_501 })
    ).toBe("fast");
    // Ten days allow ten days' limit.
    expect(
      judgeReading({
        ...base,
        at: "2026-11-21T07:00:00.000Z",
        value: 25_000,
      })
    ).toBeNull();
  });

  test("without a limit, only the order counts", () => {
    expect(
      judgeReading({ ...base, value: 900_000, maxDailyIncrease: null })
    ).toBeNull();
  });

  test("the first reading is never flagged unless it passes the next one", () => {
    expect(judgeReading({ ...base, previous: null })).toBeNull();
    expect(
      judgeReading({
        ...base,
        previous: null,
        next: { at: "2026-11-13T07:00:00.000Z", value: 1 },
      })
    ).toBe("ahead");
  });

  test("Bakım §4.1: more than the factor times the usage is fast", () => {
    const usage = { delta: 1400, days: 14 };
    const average = {
      ...base,
      maxDailyIncrease: null,
      averageFactor: 5,
      usage,
    };
    expect(judgeReading({ ...average, value: 10_500 })).toBeNull();
    expect(judgeReading({ ...average, value: 10_501 })).toBe("fast");
    expect(judgeReading({ ...average, usage: null, value: 99_999 })).toBeNull();
  });

  test("whole numbers past 2^53 in the products compare exactly", () => {
    expect(
      judgeReading({
        ...base,
        value: 999_999_999_999,
        previous: { at: "2016-11-12T07:00:00.000Z", value: 1 },
        maxDailyIncrease: 1_000_000_000,
      })
    ).toBeNull();
  });
});

describe("the meter usage", () => {
  test("the newest of the last three less the oldest, over their days", () => {
    expect(
      meterUsage([
        { day: "2026-03-31", value: 13_000 },
        { day: "2026-02-01", value: 11_000 },
        { day: "2026-01-01", value: 10_000 },
        { day: "2025-01-01", value: 0 },
      ])
    ).toEqual({ delta: 3000, days: 89 });
  });

  test("none with one reading, fewer than 14 days or no rise", () => {
    expect(meterUsage([{ day: "2026-01-01", value: 5 }])).toBeNull();
    expect(
      meterUsage([
        { day: "2026-01-14", value: 100 },
        { day: "2026-01-01", value: 0 },
      ])
    ).toBeNull();
    expect(
      meterUsage([
        { day: "2026-01-15", value: 100 },
        { day: "2026-01-01", value: 0 },
      ])
    ).toEqual({ delta: 100, days: 14 });
    expect(
      meterUsage([
        { day: "2026-03-01", value: 100 },
        { day: "2026-01-01", value: 100 },
      ])
    ).toBeNull();
  });
});

describe("the plan state", () => {
  const plan: PlanStateInput = {
    interval: { unit: "month", every: 12 },
    meterEvery: 10_000,
    startOn: "2026-01-01",
    startMeter: 10_000,
    reminderDays: 15,
    meterUnit: "km",
    lastDone: null,
    readings: [],
  };

  test("service engine §15 scenario 5: 33,3 a day forecasts 210 days after the second reading", () => {
    const state = planStateOf({
      ...plan,
      lastDone: { on: "2026-01-01", meter: 10_000 },
      readings: [
        { day: "2026-04-01", value: 13_000 },
        { day: "2026-01-01", value: 10_000 },
      ],
    });
    expect(state).toEqual({
      lastDoneOn: "2026-01-01",
      lastDoneMeter: 10_000,
      nextOn: "2027-01-01",
      nextMeter: 20_000,
      currentMeter: 13_000,
      usageDelta: 3000,
      usageDays: 90,
      forecastOn: "2026-10-28",
      dueOn: "2026-10-28",
      remindOn: "2026-10-13",
      meterDue: false,
    });
  });

  test("the calendar wins when the meter barely moves; without readings only the date counts", () => {
    expect(
      planStateOf({
        ...plan,
        readings: [
          { day: "2026-04-01", value: 10_300 },
          { day: "2026-01-01", value: 10_000 },
        ],
      }).dueOn
    ).toBe("2027-01-01");
    const bare = planStateOf(plan);
    expect(bare.dueOn).toBe("2027-01-01");
    expect(bare.forecastOn).toBeNull();
    expect(bare.currentMeter).toBeNull();
  });

  test("a reading at the threshold makes the meter due on its day", () => {
    const state = planStateOf({
      ...plan,
      readings: [{ day: "2026-05-02", value: 20_000 }],
    });
    expect(state.meterDue).toBe(true);
    expect(state.forecastOn).toBe("2026-05-02");
    expect(state.dueOn).toBe("2026-05-02");
  });

  test("a day interval, a meter-only plan, and a start meter left out", () => {
    expect(
      planStateOf({ ...plan, interval: { unit: "day", every: 90 } }).nextOn
    ).toBe("2026-04-01");
    const meterOnly = planStateOf({
      ...plan,
      interval: null,
      startMeter: null,
      readings: [{ day: "2026-05-02", value: 5_000 }],
    });
    expect(meterOnly).toMatchObject({
      nextOn: null,
      nextMeter: 10_000,
      forecastOn: null,
      dueOn: null,
      remindOn: null,
    });
  });

  test("a meter plan on an object without a meter, and a completion without its meter", () => {
    const state = planStateOf({
      ...plan,
      meterUnit: null,
      lastDone: { on: "2026-06-01", meter: null },
    });
    expect(state.nextMeter).toBeNull();
    expect(state.nextOn).toBe("2027-06-01");
    expect(state.lastDoneMeter).toBeNull();
  });

  test("a forecast beyond a hundred years is none, and an ended calendar gives no day", () => {
    const state = planStateOf({
      ...plan,
      interval: null,
      meterEvery: 1_000_000_000,
      startMeter: 0,
      readings: [
        { day: "2026-03-01", value: 1 },
        { day: "2026-01-01", value: 0 },
      ],
    });
    expect(state.forecastOn).toBeNull();
    expect(
      planStateOf({
        ...plan,
        meterEvery: null,
        interval: { unit: "month", every: 999 },
        startOn: "9990-01-01",
      }).nextOn
    ).toBeNull();
  });

  test("where a plan stands on a day", () => {
    const state = {
      dueOn: "2026-11-20",
      remindOn: "2026-11-05",
      meterDue: false,
    };
    expect(planStatusOf(state, false, "2026-11-01")).toBe("inactive");
    expect(planStatusOf(state, true, "2026-11-01")).toBe("ok");
    expect(planStatusOf(state, true, "2026-11-05")).toBe("upcoming");
    expect(planStatusOf(state, true, "2026-11-20")).toBe("due");
    expect(planStatusOf(state, true, "2026-11-21")).toBe("overdue");
    expect(
      planStatusOf(
        { dueOn: null, remindOn: null, meterDue: true },
        true,
        "2026-11-01"
      )
    ).toBe("due");
    expect(
      planStatusOf(
        { dueOn: null, remindOn: null, meterDue: false },
        true,
        "2026-11-01"
      )
    ).toBe("ok");
  });
});

describe("the refusal and the texts", () => {
  test("an AssetError crosses a process with its class, code and fields", () => {
    const error = new AssetError("Yok.", "NOT_FOUND", {
      fields: [{ field: "code", message: "Yok." }],
    });
    expect(isAssetError(error)).toBe(true);
    const revived = reviveAssetError(error.toJSON());
    expect(revived).toBeInstanceOf(AssetError);
    expect(revived.code).toBe("NOT_FOUND");
    expect(revived.fields).toEqual([{ field: "code", message: "Yok." }]);
    expect(isAssetError(new Error("x"))).toBe(false);
  });

  test("several issues read as the first one's sentence, none as the fallback", () => {
    expect(
      invalidFields(
        [
          { field: "a", message: "A" },
          { field: "b", message: "B" },
        ],
        "F"
      ).message
    ).toBe("A");
    expect(invalidFields([], "F").message).toBe("F");
  });

  test("a program's words lay over the defaults", () => {
    expect(mergeAssetTexts()).toBe(ASSET_TEXTS);
    const texts = mergeAssetTexts({ objects: { notFound: "Yok." } });
    expect(texts.objects.notFound).toBe("Yok.");
    expect(texts.objects.cycle).toBe(ASSET_TEXTS.objects.cycle);
  });
});
