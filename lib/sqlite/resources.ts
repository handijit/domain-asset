import { uniqueKey } from "@handijitcom/data";
import type { Row } from "@handijitcom/data";
import type { SqlValue } from "@handijitcom/data/sqlite";

import { LIMITS } from "@handijitcom/domain-asset";
import type {
  Countable,
  CountableAvailability,
  CountableId,
  AssetTypeId,
  CountableInput,
  ObjectId,
  ObjectOccupancy,
  Occupancy,
  OccupancyId,
  OccupancyInput,
  OccupancyStatus,
  Ref,
  ReleasedPromise,
} from "@handijitcom/domain-asset";

import {
  checkDate,
  checkId,
  checkInstant,
  checkInteger,
  checkRef,
  checkText,
} from "./context";
import type { Internals, Issues } from "./context";
import { toCountable, toOccupancy } from "./rows";

/** The part of the service over countable resources (`countable`, catalog Ç16). */
type CountablePart = {
  /** Saves a countable resource; answers its id. */
  readonly save: (input: CountableInput) => CountableId;
  readonly get: (id: CountableId) => Countable | null;
  /** Live resources, by code. */
  readonly list: (options?: {
    readonly objectId?: ObjectId;
    readonly kind?: string;
    readonly branchIds?: readonly string[] | null;
  }) => Countable[];
  readonly remove: (id: CountableId, version: number) => void;
  /**
   * How many can be used: `domain-scheduling` checks a session's count against it (it keeps no
   * countable table of its own).
   */
  readonly availability: (id: CountableId) => CountableAvailability | null;
};

/** The part of the service over occupancy and timed promises (`occupancy`). */
type OccupancyPart = {
  /** Fills an object from a day (a bed by a resident); refuses beyond its capacity (`FULL`). */
  readonly occupy: (input: OccupancyInput) => OccupancyId;
  /**
   * Promises an object until `expiresAt` (a bed "söz verildi"); a promise counts against the
   * capacity until it lapses, then the object is free again without any write.
   */
  readonly promise: (
    input: OccupancyInput & { readonly expiresAt: string }
  ) => OccupancyId;
  /**
   * Turns a promise that has not lapsed into a stay; `occupant` moves it to the record that
   * fills the object now (the enrolment made from the application), `fromDate` to the day it
   * is filled from. The promise's `source` stays.
   */
  readonly convert: (
    id: OccupancyId,
    version: number,
    options?: {
      readonly occupant?: Ref;
      readonly occupantName?: string;
      readonly fromDate?: string;
    }
  ) => void;
  /** Ends a stay or a promise on its last day (included). */
  readonly end: (id: OccupancyId, version: number, toDate: string) => void;
  /** Soft-deletes a row entered by mistake or a cancelled promise. */
  readonly cancel: (id: OccupancyId, version: number) => void;
  readonly get: (id: OccupancyId) => Occupancy | null;
  /** The object's rows on a day (lapsed promises left out), or all of them when `on` is absent. */
  readonly list: (
    objectId: ObjectId,
    options?: { readonly on?: string }
  ) => Occupancy[];
  /** How full the object is on a day (default today). */
  readonly status: (
    objectId: ObjectId,
    options?: { readonly on?: string }
  ) => OccupancyStatus;
  /** The rows of one occupant (an enrolment's bed), the latest first. */
  readonly byOccupant: (occupantId: string) => Occupancy[];
  /** The rows given for one source (the promise of an application), the latest first. */
  readonly bySource: (sourceId: string) => Occupancy[];
  /**
   * The promises that have lapsed by `at` (default now) and are not released yet, the earliest
   * lapsed first.
   */
  readonly expired: (options?: {
    readonly at?: string;
    readonly objectIds?: readonly ObjectId[];
  }) => Occupancy[];
  /**
   * Releases the promises that have lapsed by `at` (default now; never after it): each gets
   * its release time and an `asset.occupancy.released` event with its object's type (the
   * engine's `units.hold.expire`). Answers what it released, the earliest lapsed first;
   * running it again releases nothing more.
   */
  readonly releaseExpired: (options?: {
    readonly at?: string;
  }) => ReleasedPromise[];
  /**
   * How full each object is on a day (default today), in the order given: an occupancy grid
   * over a building in one read.
   */
  readonly statuses: (
    objectIds: readonly ObjectId[],
    options?: { readonly on?: string }
  ) => ObjectOccupancy[];
};

const END = "9999-12-31";

const createCountable = (x: Internals): CountablePart => {
  const { texts } = x;
  const words = texts.countable;
  const store = x.stores.countable;

  const require = (id: string): Row =>
    store.get(id) ?? x.fail("countable.notFound");

  const save = (input: CountableInput): CountableId =>
    x.data.transaction(() => {
      const row = input.id === null ? undefined : require(input.id);
      const issues: Issues = [];
      // What a change leaves out keeps its stored value.
      const before = row === undefined ? null : toCountable(row);
      const objectId =
        input.objectId === undefined
          ? (before?.objectId ?? null)
          : input.objectId;
      if (objectId !== null && x.stores.object.get(objectId) === undefined)
        issues.push({
          field: "objectId",
          message: texts.objects.parentMissing,
        });
      const kind = checkText(issues, "kind", input.kind, {
        max: LIMITS.kind,
        empty: words.kindRequired,
        long: words.kindTooLong,
      });
      const code = checkText(issues, "code", input.code, {
        max: LIMITS.code,
        empty: words.codeRequired,
        long: words.codeTooLong,
      });
      if (
        code !== "" &&
        x.get(
          "SELECT 1 AS found FROM asset_countable WHERE code_key = ? AND deleted_at IS NULL AND id IS NOT ?",
          uniqueKey(code),
          (row?.id as string | undefined) ?? null
        ) !== undefined
      )
        issues.push({ field: "code", message: words.codeTaken });
      const name = checkText(issues, "name", input.name ?? before?.name, {
        max: LIMITS.name,
        long: words.nameTooLong,
      });
      const count = checkInteger(x, issues, "count", input.count, {
        min: 0,
        max: LIMITS.count,
        label: words.count,
        nullable: false,
      });
      const outOfService = checkInteger(
        x,
        issues,
        "outOfService",
        input.outOfService ?? before?.outOfService ?? 0,
        {
          min: 0,
          max: LIMITS.count,
          label: words.outOfService,
          nullable: false,
        }
      );
      if (count !== null && outOfService !== null && outOfService > count)
        issues.push({
          field: "outOfService",
          message: words.outOfServiceAbove,
        });
      const capacityEach = checkInteger(
        x,
        issues,
        "capacityEach",
        input.capacityEach === undefined
          ? (before?.capacityEach ?? null)
          : input.capacityEach,
        {
          min: 1,
          max: LIMITS.capacity,
          label: words.capacityEach,
          nullable: true,
        }
      );
      const branchId = checkId(
        issues,
        "branchId",
        input.branchId === undefined
          ? (before?.branchId ?? null)
          : input.branchId,
        texts.common.branchInvalid
      );
      const note = checkText(issues, "note", input.note ?? before?.note, {
        max: LIMITS.note,
        long: texts.common.noteTooLong,
      });
      x.refuseAll(issues);
      const columns = {
        object_id: objectId,
        kind,
        code,
        code_key: uniqueKey(code),
        name,
        count,
        out_of_service: outOfService,
        capacity_each: capacityEach,
        branch_id: branchId,
        note,
      };
      const saved =
        row === undefined
          ? store.insert(columns)
          : store.update(row.id as string, x.versionOf(input.version), columns);
      return saved.id as CountableId;
    });

  const get = (id: CountableId): Countable | null => {
    const row = store.get(id);
    return row === undefined ? null : toCountable(row);
  };

  const list: CountablePart["list"] = (options = {}) => {
    const where: string[] = ["1"];
    const params: SqlValue[] = [];
    if (options.objectId !== undefined) {
      where.push("object_id = ?");
      params.push(options.objectId);
    }
    if (options.kind !== undefined) {
      where.push("kind = ?");
      params.push(options.kind);
    }
    const branchIds = options.branchIds ?? null;
    if (branchIds !== null) {
      where.push(
        `(branch_id IS NULL${branchIds.map(() => " OR branch_id = ?").join("")})`
      );
      params.push(...branchIds);
    }
    return store
      .list({ where: where.join(" AND "), params, orderBy: "code_key, id" })
      .map(toCountable);
  };

  const remove = (id: CountableId, version: number): void =>
    x.data.transaction(() => {
      require(id);
      store.remove(id, version);
    });

  const availability = (id: CountableId): CountableAvailability | null => {
    const item = get(id);
    if (item === null) return null;
    const available = item.count - item.outOfService;
    return {
      count: item.count,
      outOfService: item.outOfService,
      available,
      capacity: available * (item.capacityEach ?? 1),
    };
  };

  return { save, get, list, remove, availability };
};

const createOccupancy = (x: Internals): OccupancyPart => {
  const { texts } = x;
  const words = texts.occupancy;
  const store = x.stores.occupancy;

  const require = (id: string): Row =>
    store.get(id) ?? x.fail("occupancy.notFound");

  /** The live rows of an object that count now: stays, and promises that have not lapsed. */
  const counting = (objectId: string, exceptId: string | null): Row[] =>
    x.all<Row>(
      `SELECT * FROM asset_occupancy WHERE object_id = ? AND deleted_at IS NULL AND id IS NOT ?
         AND (expires_at IS NULL OR expires_at > ?) ORDER BY from_date, id`,
      objectId,
      exceptId,
      x.now()
    );

  /** Refuses a row over [from, to] when the most rows at once there would pass the capacity. */
  const checkRoom = (
    objectId: string,
    from: string,
    to: string | null,
    exceptId: string | null
  ): void => {
    const object = x.stores.object.get(objectId) as Row;
    const capacity = (object.capacity as number | null) ?? 1;
    const end = to ?? END;
    const overlapping = counting(objectId, exceptId).filter(
      (row) =>
        (row.from_date as string) <= end &&
        from <= ((row.to_date as string | null) ?? END)
    );
    const points = [
      from,
      ...overlapping.map((row) => row.from_date as string),
    ].filter((day) => day >= from && day <= end);
    const taken = Math.max(
      ...points.map(
        (day) =>
          overlapping.filter(
            (row) =>
              (row.from_date as string) <= day &&
              day <= ((row.to_date as string | null) ?? END)
          ).length
      )
    );
    if (taken + 1 > capacity)
      x.fail("occupancy.full", {
        values: {
          name:
            (object.name as string) === ""
              ? (object.code as string)
              : (object.name as string),
          capacity,
          taken,
        },
        field: "objectId",
      });
  };

  const open = (input: OccupancyInput, expiresAt: string | null): OccupancyId =>
    x.data.transaction(() => {
      if (x.stores.object.get(input.objectId) === undefined)
        x.fail("objects.notFound", { field: "objectId" });
      const issues: Issues = [];
      const occupant = checkRef(x, issues, "occupant", input.occupant);
      if ((input.occupant as unknown) === null || input.occupant === undefined)
        issues.push({ field: "occupant", message: words.occupantRequired });
      const name = checkText(issues, "occupantName", input.occupantName, {
        max: LIMITS.name,
        long: texts.common.nameTooLong,
      });
      const from = checkDate(x, issues, "fromDate", input.fromDate);
      const to = checkDate(x, issues, "toDate", input.toDate, true);
      if (from !== null && to !== null && to < from)
        issues.push({ field: "toDate", message: words.rangeInvalid });
      const source = checkRef(x, issues, "source", input.source);
      if (expiresAt !== null) {
        checkInstant(x, issues, "expiresAt", expiresAt);
        const now = Date.parse(x.now());
        const until = Date.parse(expiresAt);
        if (!(until > now && until <= now + LIMITS.promiseDays * 86_400_000))
          issues.push({ field: "expiresAt", message: words.expiresInvalid });
      }
      const note = checkText(issues, "note", input.note, {
        max: LIMITS.note,
        long: texts.common.noteTooLong,
      });
      x.refuseAll(issues);
      checkRoom(input.objectId, from as string, to, null);
      const row = store.insert({
        object_id: input.objectId,
        kind: expiresAt === null ? "stay" : "promise",
        occupant_type: occupant?.type,
        occupant_id: occupant?.id,
        occupant_name: name,
        from_date: from,
        to_date: to,
        expires_at: expiresAt,
        source_type: source?.type ?? null,
        source_id: source?.id ?? null,
        note,
      });
      x.emit({
        type: "asset.occupancy.saved",
        occupancyId: row.id as OccupancyId,
        objectId: input.objectId,
      });
      return row.id as OccupancyId;
    });

  const convert: OccupancyPart["convert"] = (id, version, options = {}) =>
    x.data.transaction(() => {
      const row = require(id);
      if (row.kind !== "promise") x.fail("occupancy.notPromise");
      if ((row.expires_at as string) <= x.now()) x.fail("occupancy.expired");
      const issues: Issues = [];
      const occupant =
        options.occupant === undefined
          ? null
          : checkRef(x, issues, "occupant", options.occupant);
      const name = checkText(
        issues,
        "occupantName",
        options.occupantName ?? (row.occupant_name as string),
        { max: LIMITS.name, long: texts.common.nameTooLong }
      );
      const from = checkDate(
        x,
        issues,
        "fromDate",
        options.fromDate ?? (row.from_date as string)
      ) as string;
      const to = row.to_date as string | null;
      if (to !== null && to < from)
        issues.push({ field: "fromDate", message: words.rangeInvalid });
      x.refuseAll(issues);
      if (from !== row.from_date)
        checkRoom(row.object_id as string, from, to, id);
      store.update(id, version, {
        kind: "stay",
        expires_at: null,
        occupant_name: name,
        from_date: from,
        ...(occupant === null
          ? {}
          : { occupant_type: occupant.type, occupant_id: occupant.id }),
      });
      x.emit({
        type: "asset.occupancy.saved",
        occupancyId: id,
        objectId: row.object_id as ObjectId,
      });
    });

  const end = (id: OccupancyId, version: number, toDate: string): void =>
    x.data.transaction(() => {
      const row = require(id);
      const issues: Issues = [];
      const to = checkDate(x, issues, "toDate", toDate);
      if (to !== null && to < (row.from_date as string))
        issues.push({ field: "toDate", message: words.rangeInvalid });
      x.refuseAll(issues);
      checkRoom(row.object_id as string, row.from_date as string, to, id);
      store.update(id, version, { to_date: to });
      x.emit({
        type: "asset.occupancy.saved",
        occupancyId: id,
        objectId: row.object_id as ObjectId,
      });
    });

  const cancel = (id: OccupancyId, version: number): void =>
    x.data.transaction(() => {
      require(id);
      store.remove(id, version);
    });

  const get = (id: OccupancyId): Occupancy | null => {
    const row = store.get(id);
    return row === undefined ? null : toOccupancy(row, x.now());
  };

  const list: OccupancyPart["list"] = (objectId, options = {}) => {
    const now = x.now();
    const rows =
      options.on === undefined
        ? store.list({
            where: "object_id = ?",
            params: [objectId],
            orderBy: "from_date, id",
          })
        : counting(objectId, null).filter(
            (row) =>
              (row.from_date as string) <= (options.on as string) &&
              (options.on as string) <= ((row.to_date as string | null) ?? END)
          );
    return rows.map((row) => toOccupancy(row, now));
  };

  const status: OccupancyPart["status"] = (objectId, options = {}) => {
    const object = x.stores.object.get(objectId) ?? x.fail("objects.notFound");
    const rows = list(objectId, { on: options.on ?? x.today() });
    const capacity = (object.capacity as number | null) ?? 1;
    const occupied = rows.filter((row) => row.kind === "stay").length;
    const promised = rows.length - occupied;
    return {
      capacity,
      occupied,
      promised,
      free: Math.max(0, capacity - rows.length),
    };
  };

  const byOccupant = (occupantId: string): Occupancy[] => {
    const now = x.now();
    return store
      .list({
        where: "occupant_id = ?",
        params: [occupantId],
        orderBy: "from_date DESC, id DESC",
      })
      .map((row) => toOccupancy(row, now));
  };

  const bySource = (sourceId: string): Occupancy[] => {
    const now = x.now();
    return store
      .list({
        where: "source_id = ?",
        params: [sourceId],
        orderBy: "from_date DESC, id DESC",
      })
      .map((row) => toOccupancy(row, now));
  };

  /** The live lapsed promises not released by `at`, checked: never after the file's clock. */
  const lapsed = (
    at: string | undefined,
    objectIds?: readonly ObjectId[]
  ): Row[] => {
    const now = x.now();
    const issues: Issues = [];
    const until = checkInstant(x, issues, "at", at ?? now);
    if (issues.length === 0 && Date.parse(until) > Date.parse(now))
      issues.push({ field: "at", message: words.atFuture });
    x.refuseAll(issues);
    const where = [
      "kind = 'promise'",
      "closed_at IS NULL",
      "deleted_at IS NULL",
      "expires_at <= ?",
    ];
    const params: SqlValue[] = [until];
    if (objectIds !== undefined) {
      where.push(
        objectIds.length === 0
          ? "0"
          : `object_id IN (${objectIds.map(() => "?").join(", ")})`
      );
      params.push(...objectIds);
    }
    return x.all<Row>(
      `SELECT * FROM asset_occupancy WHERE ${where.join(" AND ")} ORDER BY expires_at, id`,
      ...params
    );
  };

  const expired: OccupancyPart["expired"] = (options = {}) => {
    const now = x.now();
    return lapsed(options.at, options.objectIds).map((row) =>
      toOccupancy(row, now)
    );
  };

  const releaseExpired: OccupancyPart["releaseExpired"] = (options = {}) =>
    x.data.transaction(() => {
      const rows = lapsed(options.at);
      return rows.map((row) => {
        const saved = store.update(row.id as string, row.version as number, {
          closed_at: x.now(),
        });
        const object = x.get<{ type_id: string }>(
          "SELECT type_id FROM asset_object WHERE id = ?",
          row.object_id as string
        ) as { type_id: string };
        const promise: ReleasedPromise = {
          ...toOccupancy(saved, x.now()),
          typeId: object.type_id as AssetTypeId,
        };
        x.emit({ type: "asset.occupancy.released", promise });
        return promise;
      });
    });

  const statuses: OccupancyPart["statuses"] = (objectIds, options = {}) => {
    if (objectIds.length > LIMITS.batch)
      x.fail("objects.batch", {
        values: { max: LIMITS.batch },
        field: "objectIds",
      });
    const issues: Issues = [];
    const on = checkDate(x, issues, "on", options.on ?? x.today()) as string;
    x.refuseAll(issues);
    if (objectIds.length === 0) return [];
    const marks = objectIds.map(() => "?").join(", ");
    const capacities = new Map(
      x
        .all<{ id: string; capacity: number | null }>(
          `SELECT id, capacity FROM asset_object WHERE id IN (${marks}) AND deleted_at IS NULL`,
          ...objectIds
        )
        .map((row) => [row.id, row.capacity ?? 1])
    );
    const rows = x.all<{
      object_id: string;
      kind: string;
      to_date: string | null;
    }>(
      `SELECT object_id, kind, to_date FROM asset_occupancy WHERE object_id IN (${marks})
         AND deleted_at IS NULL AND (expires_at IS NULL OR expires_at > ?)
         AND from_date <= ? AND (to_date IS NULL OR to_date >= ?)`,
      ...objectIds,
      x.now(),
      on,
      on
    );
    return objectIds.map((objectId) => {
      const capacity =
        capacities.get(objectId) ??
        x.fail("objects.notFound", { field: "objectIds" });
      const own = rows.filter((row) => row.object_id === objectId);
      const occupied = own.filter((row) => row.kind === "stay").length;
      const ends = own
        .map((row) => row.to_date)
        .filter((day): day is string => day !== null)
        .sort();
      return {
        objectId,
        capacity,
        occupied,
        promised: own.length - occupied,
        free: Math.max(0, capacity - own.length),
        endsOn: ends[0] ?? null,
      };
    });
  };

  return {
    occupy: (input) => open(input, null),
    promise: (input) => open(input, input.expiresAt),
    convert,
    end,
    cancel,
    get,
    list,
    status,
    byOccupant,
    bySource,
    expired,
    releaseExpired,
    statuses,
  };
};

export { createCountable, createOccupancy };
export type { CountablePart, OccupancyPart };
