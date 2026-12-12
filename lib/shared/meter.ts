import { daysBetween } from "@handijitcom/date";

import type { ReadingFlag } from "../types/model";
import { FORECAST } from "./constants";

const DAY_MS = 86_400_000;

/** A trusted reading next to the one judged: when it was read and what it showed. */
type Neighbour = { readonly at: string; readonly value: number };

/** An object's daily usage as a fraction: `delta` units over `days` days. */
type Usage = { readonly delta: number; readonly days: number };

/** What `judgeReading` looks at. */
type JudgeInput = {
  readonly value: number;
  /** When it was read (ISO 8601 UTC). */
  readonly at: string;
  /** The last trusted reading at or before `at`. */
  readonly previous: Neighbour | null;
  /** The first trusted reading after `at` (a reading entered late). */
  readonly next: Neighbour | null;
  /** The type's daily limit; null for none. */
  readonly maxDailyIncrease: number | null;
  /** The type's factor over the daily usage; null for none. */
  readonly averageFactor: number | null;
  /** The usage before this reading (`meterUsage`); null without enough history. */
  readonly usage: Usage | null;
};

/**
 * Whether a reading looks wrong when it is entered (Oto Servis §3.1, Bakım §4.1, one rule):
 * below the trusted reading before it (`backward`), above the one after it (`ahead`), or rising
 * faster per day than the type's limit or than `averageFactor` times the object's usage
 * (`fast`). Elapsed time counts at least one day, so readings of the same day are held to one
 * day's limit. Whole numbers only: the comparison runs on `BigInt`, never on fractions.
 */
const judgeReading = (input: JudgeInput): ReadingFlag | null => {
  const { value, previous, next } = input;
  if (previous !== null && value < previous.value) return "backward";
  if (next !== null && value > next.value) return "ahead";
  if (previous === null) return null;
  const increase = BigInt(value - previous.value);
  const elapsed = BigInt(
    Math.max(DAY_MS, Date.parse(input.at) - Date.parse(previous.at))
  );
  const day = BigInt(DAY_MS);
  if (
    input.maxDailyIncrease !== null &&
    increase * day > BigInt(input.maxDailyIncrease) * elapsed
  )
    return "fast";
  const { usage, averageFactor } = input;
  if (
    averageFactor !== null &&
    usage !== null &&
    increase * day * BigInt(usage.days) >
      BigInt(averageFactor) * BigInt(usage.delta) * elapsed
  )
    return "fast";
  return null;
};

/**
 * The daily usage from the last trusted readings, newest first (service engine §4): the newest
 * of the last three less the oldest, over the days between them. Null with fewer than two
 * readings, less than 14 days between them, or no rise.
 */
const meterUsage = (
  readings: readonly { readonly day: string; readonly value: number }[]
): Usage | null => {
  const window = readings.slice(0, FORECAST.readings);
  if (window.length < FORECAST.minReadings) return null;
  const newest = window[0] as { day: string; value: number };
  const oldest = window[window.length - 1] as { day: string; value: number };
  const days = daysBetween(oldest.day, newest.day);
  const delta = newest.value - oldest.value;
  if (days < FORECAST.minDays || delta <= 0) return null;
  return { delta, days };
};

export { judgeReading, meterUsage };
export type { JudgeInput, Neighbour, Usage };
