import { fillText } from "@handijitcom/app-kit";
import { toInstant } from "@handijitcom/data";
import type { Row } from "@handijitcom/data";
import { addDays, zonedTimeToInstant } from "@handijitcom/date";

import {
  judgeReading,
  LIMITS,
  METER_FACTOR_ONE,
  meterUsage,
} from "@handijitcom/domain-asset";
import type {
  AssetType,
  MeterConsumption,
  MeterReading,
  ObjectId,
  ReadingId,
  ReadingInput,
} from "@handijitcom/domain-asset";

import {
  checkDate,
  checkInstant,
  checkInteger,
  checkRef,
  checkText,
} from "./context";
import type { Internals, Issues } from "./context";
import { toReading } from "./rows";
import type { TypesPart } from "./types";

/** The part of the service over the meter reading ledger (`meters`). */
type MetersPart = {
  /**
   * Posts a reading in the object type's meter unit, flagged when it looks wrong (below the
   * reading before it, above the one after it, or more per day than the type allows); a flagged
   * reading counts for nothing until confirmed. Posting the same source again answers the
   * reading it posted. Rebuilds the object's plan states.
   */
  readonly post: (input: ReadingInput) => MeterReading;
  /** Voids a reading entered by mistake (a void row, never a change); answers the reading. */
  readonly void: (id: ReadingId, reason: string) => MeterReading;
  /** Confirms a flagged reading (a meter replaced, a long trip); answers the reading. */
  readonly confirm: (id: ReadingId, note?: string) => MeterReading;
  readonly get: (id: ReadingId) => MeterReading | null;
  /** The object's readings, the latest first (voided ones too, marked). */
  readonly history: (
    objectId: ObjectId,
    options?: { readonly limit?: number }
  ) => MeterReading[];
  /** The last reading that counts: derived, never stored on the object. */
  readonly last: (objectId: ObjectId) => MeterReading | null;
  /**
   * Each object's meter use over a period, `from` to `to` (company days, both included), in the
   * order given (a meter consumption list for cost allocation): the opening reading (the last
   * trusted one before `from`, else the period's first), the closing one (the last trusted one
   * on or before `to`), their difference and that times the object's meter factor. A period's
   * closing reading opens the next one, so back-to-back periods add up to the whole range.
   */
  readonly consumption: (
    objectIds: readonly ObjectId[],
    period: { readonly from: string; readonly to: string }
  ) => MeterConsumption[];
};

/** Readings that count: not voided, and not flagged unless confirmed. */
const TRUSTED =
  "kind = 'reading' AND voided_by IS NULL AND (flag IS NULL OR confirmed_by IS NOT NULL)";

/** The object's trusted readings at or before `upTo` (every one when absent), latest first. */
const trustedReadings = (
  x: Internals,
  objectId: string,
  limit: number,
  upTo?: string
): MeterReading[] =>
  x
    .all<Row>(
      `SELECT * FROM asset_meter_reading WHERE object_id = ? AND ${TRUSTED}
       ${upTo === undefined ? "" : "AND read_at <= ?"}
       ORDER BY read_at DESC, id DESC LIMIT ?`,
      ...(upTo === undefined ? [objectId, limit] : [objectId, upTo, limit])
    )
    .map((row) => toReading(row, x.dayOf(row.read_at as string)));

/** The last instant of a company day. */
const endOfDay = (x: Internals, day: string): string =>
  toInstant(
    zonedTimeToInstant(addDays(day, 1), "00:00", { timeZone: x.timeZone }) - 1
  );

/** The last trusted reading of an object, or null. */
const lastTrustedReading = (
  x: Internals,
  objectId: string
): MeterReading | null => trustedReadings(x, objectId, 1)[0] ?? null;

const createMeters = (
  x: Internals,
  types: TypesPart,
  changed: (objectId: ObjectId) => void
): MetersPart => {
  const { texts } = x;
  const words = texts.meters;
  const store = x.stores.meterReading;

  const reading = (row: Row): MeterReading =>
    toReading(row, x.dayOf(row.read_at as string));

  const requireReading = (id: string): Row => {
    const row = store.get(id);
    return row !== undefined && row.kind === "reading"
      ? row
      : x.fail("meters.notFound");
  };

  const post = (input: ReadingInput): MeterReading =>
    x.data.transaction(() => {
      const object =
        x.stores.object.get(input.objectId) ??
        x.fail("objects.notFound", { field: "objectId" });
      const type = types.get(object.type_id as AssetType["id"]) as AssetType;
      const unit =
        type.meterUnit ?? x.fail("meters.noMeter", { field: "objectId" });
      const issues: Issues = [];
      const value = checkInteger(x, issues, "value", input.value, {
        min: 0,
        max: LIMITS.meter,
        label: words.value,
        nullable: false,
      }) as number;
      const at = checkInstant(x, issues, "at", input.at ?? x.now());
      // A reading dated ahead (a mistyped year) would make every later reading look wrong.
      if (Date.parse(at) > Date.parse(x.now()) + 86_400_000)
        issues.push({ field: "at", message: words.atFuture });
      const source = checkRef(x, issues, "source", input.source);
      const note = checkText(issues, "note", input.note, {
        max: LIMITS.note,
        long: texts.common.noteTooLong,
      });
      x.refuseAll(issues);
      if (source !== null) {
        const posted = x.get<Row>(
          `SELECT * FROM asset_meter_reading WHERE object_id = ? AND kind = 'reading'
             AND source_type = ? AND source_id = ? AND voided_by IS NULL LIMIT 1`,
          input.objectId,
          source.type,
          source.id
        );
        if (posted !== undefined) return reading(posted);
      }
      const before = trustedReadings(x, input.objectId, 3, at);
      const next = x.get<{ read_at: string; value: number }>(
        `SELECT read_at, value FROM asset_meter_reading WHERE object_id = ? AND ${TRUSTED}
           AND read_at > ? ORDER BY read_at, id LIMIT 1`,
        input.objectId,
        at
      );
      const previous = before[0];
      const flag = judgeReading({
        value,
        at,
        previous:
          previous === undefined
            ? null
            : { at: previous.at, value: previous.value },
        next:
          next === undefined ? null : { at: next.read_at, value: next.value },
        maxDailyIncrease: type.maxDailyIncrease,
        averageFactor: type.averageFactor,
        usage: meterUsage(before),
      });
      const row = store.insert({
        object_id: input.objectId,
        kind: "reading",
        read_at: at,
        value,
        unit,
        source_type: source?.type ?? null,
        source_id: source?.id ?? null,
        flag,
        target_id: null,
        note,
      });
      const posted = reading(row);
      changed(input.objectId);
      x.emit({ type: "asset.meter.posted", reading: posted });
      return posted;
    });

  /** A void or confirm row for a reading, and the bond on the reading. */
  const follow = (
    row: Row,
    kind: "void" | "confirm",
    note: string
  ): MeterReading => {
    const entry = store.insert({
      object_id: row.object_id,
      kind,
      read_at: row.read_at,
      value: row.value,
      unit: row.unit,
      source_type: null,
      source_id: null,
      flag: null,
      target_id: row.id,
      note,
    });
    const linked = store.link(
      row.id as string,
      kind === "void" ? "voided_by" : "confirmed_by",
      entry.id as string
    );
    changed(row.object_id as ObjectId);
    return reading(linked);
  };

  const voidReading = (id: ReadingId, reason: string): MeterReading =>
    x.data.transaction(() => {
      const row = requireReading(id);
      if (row.voided_by !== null) x.fail("meters.alreadyVoided");
      const issues: Issues = [];
      const note = checkText(issues, "reason", reason, {
        max: LIMITS.note,
        empty: words.reasonRequired,
        long: texts.common.noteTooLong,
      });
      x.refuseAll(issues);
      const voided = follow(row, "void", note);
      x.emit({ type: "asset.meter.voided", reading: voided });
      return voided;
    });

  const confirm = (id: ReadingId, note?: string): MeterReading =>
    x.data.transaction(() => {
      const row = requireReading(id);
      if (row.voided_by !== null) x.fail("meters.alreadyVoided");
      if (row.flag === null) x.fail("meters.notFlagged");
      if (row.confirmed_by !== null) x.fail("meters.alreadyConfirmed");
      const issues: Issues = [];
      const text = checkText(issues, "note", note, {
        max: LIMITS.note,
        long: texts.common.noteTooLong,
      });
      x.refuseAll(issues);
      return follow(row, "confirm", text);
    });

  const get = (id: ReadingId): MeterReading | null => {
    const row = store.get(id);
    return row === undefined || row.kind !== "reading" ? null : reading(row);
  };

  const history: MetersPart["history"] = (objectId, options = {}) =>
    store
      .list({
        where: "object_id = ? AND kind = 'reading'",
        params: [objectId],
        orderBy: "read_at DESC, id DESC",
        limit: Math.min(
          Math.max(1, Math.trunc(options.limit ?? 100)),
          LIMITS.listLimit
        ),
      })
      .map(reading);

  const consumption: MetersPart["consumption"] = (objectIds, period) => {
    const issues: Issues = [];
    const from = checkDate(x, issues, "from", period.from);
    const to = checkDate(x, issues, "to", period.to);
    if (from !== null && to !== null && to < from)
      issues.push({ field: "to", message: words.periodInvalid });
    if (objectIds.length > LIMITS.batch)
      issues.push({
        field: "objectIds",
        message: fillText(texts.objects.batch, { max: LIMITS.batch }),
      });
    x.refuseAll(issues);
    // The end of the day before `from`: a reading on `from` itself closes the period before.
    const opening = endOfDay(x, addDays(from as string, -1));
    const closing = endOfDay(x, to as string);
    return objectIds.map((objectId) => {
      const object =
        x.stores.object.get(objectId) ??
        x.fail("objects.notFound", { field: "objectIds" });
      const factor = (object.meter_factor as number | null) ?? METER_FACTOR_ONE;
      const first =
        trustedReadings(x, objectId, 1, opening)[0] ??
        x
          .all<Row>(
            `SELECT * FROM asset_meter_reading WHERE object_id = ? AND ${TRUSTED}
               AND read_at > ? AND read_at <= ? ORDER BY read_at, id LIMIT 1`,
            objectId,
            opening,
            closing
          )
          .map(reading)[0] ??
        null;
      const latest = trustedReadings(x, objectId, 1, closing)[0] ?? null;
      const last =
        first === null || latest === null || latest.id === first.id
          ? null
          : latest;
      const delta =
        first === null || last === null ? null : last.value - first.value;
      let used: number | null = null;
      if (delta !== null) {
        // A confirmed reading below the one before it (a meter replaced) makes a negative use.
        const product = BigInt(delta) * BigInt(factor);
        const limit = BigInt(Number.MAX_SAFE_INTEGER);
        if (product > limit || -product > limit)
          x.fail("meters.consumptionTooLarge", { field: "objectIds" });
        used = Number(product);
      }
      return {
        objectId,
        from: from as string,
        to: to as string,
        first,
        last,
        delta,
        factor,
        consumption: used,
      };
    });
  };

  return {
    post,
    void: voidReading,
    confirm,
    get,
    history,
    last: (objectId) => lastTrustedReading(x, objectId),
    consumption,
  };
};

export { createMeters, endOfDay, lastTrustedReading, trustedReadings };
export type { MetersPart };
