import {
  nextAfterCompletion,
  nextOccurrence,
  nextThreshold,
} from "@handijitcom/recurrence";
import type { CalendarRule, MeterThreshold } from "@handijitcom/recurrence";
import { addDays } from "@handijitcom/date";

import type {
  MeterUnit,
  PlanInterval,
  PlanState,
  PlanStatus,
} from "../types/model";
import { meterUsage } from "./meter";
import type { Usage } from "./meter";

/** A forecast further than this many days away is no forecast (a meter that barely moves). */
const FORECAST_HORIZON_DAYS = 36_500;

/** What a plan's state is computed from. */
type PlanStateInput = {
  readonly interval: PlanInterval | null;
  /**
   * The plan's own `@handijitcom/recurrence` calendar rule instead of `interval` (the two never
   * together): its first occurrence before the first completion, then `nextAfterCompletion`.
   */
  readonly rule?: CalendarRule | null;
  readonly meterEvery: number | null;
  readonly startOn: string;
  readonly startMeter: number | null;
  readonly reminderDays: number;
  /** The object type's meter unit; null for an object without a meter. */
  readonly meterUnit: MeterUnit | null;
  /** The last completion that counts, with the meter it was done at (resolved). */
  readonly lastDone: {
    readonly on: string;
    readonly meter: number | null;
  } | null;
  /** The object's trusted readings, newest first (at least the last three when there are). */
  readonly readings: readonly {
    readonly day: string;
    readonly value: number;
  }[];
};

/** The calendar interval as a `@handijitcom/recurrence` rule counted from `startOn`. */
const calendarRule = (
  interval: PlanInterval,
  startOn: string
): CalendarRule => ({
  schema: 1,
  frequency: interval.unit === "month" ? "monthly" : "daily",
  interval: interval.every,
  start: startOn,
});

/**
 * The day the meter reaches `remaining` more at `usage` per day, counted from `fromDay` (whole
 * days, rounded down: the day it is crossed); null when that is beyond the horizon.
 */
const forecastDay = (
  fromDay: string,
  remaining: number,
  usage: Usage
): string | null => {
  const days = (BigInt(remaining) * BigInt(usage.days)) / BigInt(usage.delta);
  return days > BigInt(FORECAST_HORIZON_DAYS)
    ? null
    : addDays(fromDay, Number(days));
};

/** The earlier of two days, either of which may be missing. */
const earlier = (a: string | null, b: string | null): string | null =>
  a === null ? b : b === null || a <= b ? a : b;

/**
 * A plan's state (service engine §4 and Oto Servis V02/V07): the next day by the calendar
 * interval or the plan's own rule (`@handijitcom/recurrence`'s `nextAfterCompletion` from the last completion, or from the
 * start), the next meter threshold (`nextThreshold` from the meter of the last completion, or
 * the start reading), the day the meter is forecast to reach it from the last three trusted
 * readings (at least two, at least 14 days apart), and the earlier of the two: whichever first.
 */
const planStateOf = (
  input: PlanStateInput
): Omit<PlanState, "ruleId" | "objectId"> => {
  const { interval, meterEvery, meterUnit, lastDone, readings } = input;
  // The calendar counts from the last completion, or from the start before the first one: a
  // completion dated before the start (a service done before the plan was entered) still counts.
  // A plan's own rule falls on its occurrences: the first one before any completion, then the
  // package's next one after the completion day (a weekly rule keeps its weekdays, a monthly
  // or yearly one counts from the completion).
  const base = lastDone?.on ?? input.startOn;
  const rule = input.rule ?? null;
  const nextOn =
    rule !== null
      ? ((lastDone === null
          ? nextOccurrence(rule, rule.start)
          : nextAfterCompletion(rule, lastDone.on)
        )?.date ?? null)
      : interval === null
        ? null
        : (nextAfterCompletion(calendarRule(interval, base), base)?.date ??
          null);
  const latest = readings[0] ?? null;
  const currentMeter = latest?.value ?? null;
  let nextMeter: number | null = null;
  let forecastOn: string | null = null;
  let meterDue = false;
  let usage: Usage | null = null;
  if (meterEvery !== null && meterUnit !== null) {
    const base = lastDone?.meter ?? input.startMeter ?? 0;
    // A rule without an end always has a next threshold.
    nextMeter = (
      nextThreshold(
        { schema: 1, meter: meterUnit, every: meterEvery, start: base },
        base
      ) as MeterThreshold
    ).reading;
    usage = meterUsage(readings);
    if (latest !== null && nextMeter !== null) {
      meterDue = latest.value >= nextMeter;
      forecastOn = meterDue
        ? latest.day
        : usage === null
          ? null
          : forecastDay(latest.day, nextMeter - latest.value, usage);
    }
  }
  const dueOn = earlier(nextOn, forecastOn);
  return {
    lastDoneOn: lastDone?.on ?? null,
    lastDoneMeter: lastDone?.meter ?? null,
    nextOn,
    nextMeter,
    currentMeter,
    usageDelta: usage?.delta ?? null,
    usageDays: usage?.days ?? null,
    forecastOn,
    dueOn,
    remindOn: dueOn === null ? null : addDays(dueOn, -input.reminderDays),
    meterDue,
  };
};

/**
 * Where a plan stands on `today`: `inactive` when switched off; `overdue` after its due day;
 * `due` on its due day or once the meter reached the threshold; `upcoming` from its reminder
 * day; `ok` before.
 */
const planStatusOf = (
  state: Pick<PlanState, "dueOn" | "remindOn" | "meterDue">,
  active: boolean,
  today: string
): PlanStatus => {
  if (!active) return "inactive";
  if (state.dueOn !== null && state.dueOn < today) return "overdue";
  if (state.meterDue || (state.dueOn !== null && state.dueOn <= today))
    return "due";
  if (state.remindOn !== null && state.remindOn <= today) return "upcoming";
  return "ok";
};

export { calendarRule, planStateOf, planStatusOf };
export type { PlanStateInput };
