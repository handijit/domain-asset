import { addDays, daysBetween, getDaysInMonth } from "@handijitcom/date";

/**
 * The day `months` months after `day` (before it when negative), on the same day of the month
 * or the month's last day when it has fewer (31 January + 1 month = 28 or 29 February).
 */
const addMonths = (day: string, months: number): string => {
  const [year, month, date] = day.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  const index = year * 12 + (month - 1) + months;
  const y = Math.floor(index / 12);
  const m = index - y * 12 + 1;
  const d = Math.min(date, getDaysInMonth(y, m));
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};

/**
 * The full months from `from` to `to` (0 when `to` is not after `from`): a month is full once
 * `addMonths(from, n)` is on or before `to`, so 29 February to 28 February of the next year is
 * twelve months.
 */
const fullMonthsBetween = (from: string, to: string): number => {
  if (to <= from) return 0;
  const [fy, fm] = from.split("-").map(Number) as [number, number];
  const [ty, tm] = to.split("-").map(Number) as [number, number];
  const months = (ty - fy) * 12 + (tm - fm);
  return addMonths(from, months) <= to ? months : months - 1;
};

/** An age on a day from the day something went into service; nothing before that day. */
const ageOn = (
  inServiceOn: string,
  on: string
): { years: number; months: number; days: number } => {
  const months = fullMonthsBetween(inServiceOn, on);
  return {
    years: Math.floor(months / 12),
    months,
    days: Math.max(0, daysBetween(inServiceOn, on)),
  };
};

/**
 * The window of the last `months` months up to `on`, both ends included: 24 months up to
 * 12 November 2026 run from 13 November 2024.
 */
const monthsWindow = (
  on: string,
  months: number
): { from: string; to: string } => ({
  from: addDays(addMonths(on, -months), 1),
  to: on,
});

export { addMonths, ageOn, fullMonthsBetween, monthsWindow };
