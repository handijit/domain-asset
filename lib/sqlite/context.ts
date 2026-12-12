import { fillText } from "@handijitcom/app-kit";
import { isCalendarDate, isId, isInstant } from "@handijitcom/data";
import type { FieldIssue } from "@handijitcom/data";
import {
  createSequences,
  createStore,
  readCompany,
} from "@handijitcom/data/sqlite";
import type {
  DataContext,
  Sequences,
  SqlConnection,
  SqlValue,
  Store,
} from "@handijitcom/data/sqlite";
import { createCustomFieldStore } from "@handijitcom/domain-custom-field/sqlite";
import type { CustomFieldStore } from "@handijitcom/domain-custom-field/sqlite";
import { instantToZonedTime } from "@handijitcom/date";

import {
  assetError,
  invalidFields,
  LIMITS,
  mergeAssetTexts,
} from "@handijitcom/domain-asset";
import type {
  AssetEvent,
  AssetRefusal,
  AssetTextOverrides,
  AssetTexts,
  ObjectId,
  Ref,
} from "@handijitcom/domain-asset";

import { ASSET_TABLES } from "./tables";

/** What the work order count port is asked (`AssetServiceOptions.workOrderCount`). */
type WorkOrderCountQuery = {
  readonly objectId: ObjectId;
  /** The first day, included. */
  readonly from: string;
  /** The last day, included. */
  readonly to: string;
};

/** Options of `createAssetService`. */
type AssetServiceOptions = {
  /**
   * Told of every write inside its transaction (`@handijitcom/engine-kit`'s `events.emit` fits):
   * an engine refuses a removal through `refuse`, and follows the registry.
   */
  onEvent?: (event: AssetEvent) => void;
  /** The program's words over `ASSET_TEXTS`. */
  texts?: AssetTextOverrides;
  /**
   * The company's IANA time zone for "today" and a reading's day; default the file's company
   * record (`data_company.time_zone`), else `Europe/Istanbul`.
   */
  timeZone?: string;
  /**
   * The custom field store over the same context (`@handijitcom/domain-custom-field`); default one
   * made here. The host registers `registerCustomFieldFunctions` on the connection.
   */
  customFields?: CustomFieldStore;
  /**
   * The outbound port for an object's work order count over a period (service engine E7: the
   * failures of the last 24 months in `objects.age`). The work order package is not a
   * dependency of this module: the program passes its own count, a whole number of 0 or more.
   * Without it, `objects.age` answers no count.
   */
  workOrderCount?: (query: WorkOrderCountQuery) => number;
};

/** The stores of the module's synced tables. */
type Stores = {
  readonly type: Store;
  readonly typeRevision: Store;
  readonly object: Store;
  readonly ownership: Store;
  readonly meterReading: Store;
  readonly planPreset: Store;
  readonly planRule: Store;
  readonly planCompletion: Store;
  readonly countable: Store;
  readonly occupancy: Store;
};

/** What every part of the service shares. */
type Internals = {
  readonly data: DataContext;
  readonly db: SqlConnection;
  readonly texts: AssetTexts;
  readonly sequences: Sequences;
  readonly stores: Stores;
  readonly fields: CustomFieldStore;
  readonly timeZone: string;
  readonly emit: (event: AssetEvent) => void;
  readonly workOrderCount: NonNullable<
    AssetServiceOptions["workOrderCount"]
  > | null;
  /** One row of a query, or undefined. */
  readonly get: <T>(sql: string, ...params: SqlValue[]) => T | undefined;
  /** Every row of a query. */
  readonly all: <T>(sql: string, ...params: SqlValue[]) => T[];
  /** A refusal (ORTAK §10): its sentence from the texts, its code and `details.reason`. */
  readonly fail: (
    reason: Exclude<AssetRefusal, "invalid">,
    options?: {
      readonly field?: string;
      readonly values?: Readonly<Record<string, string | number>>;
      readonly message?: string;
    }
  ) => never;
  /** Throws the collected issues as one `INVALID`, when there are any. */
  readonly refuseAll: (issues: readonly FieldIssue[]) => void;
  /**
   * The version the caller read, for the optimistic lock (ORTAK §3): an update without one is
   * refused (`INVALID` on `version`), never written over what another form saved.
   */
  readonly versionOf: (given: number | undefined) => number;
  /** The file's clock (ISO 8601 UTC). */
  readonly now: () => string;
  /** The company's day of an instant. */
  readonly dayOf: (instant: string) => string;
  /** The company's today. */
  readonly today: () => string;
};

/** Where a check writes what it found. */
type Issues = FieldIssue[];

const makeInternals = (
  data: DataContext,
  options: AssetServiceOptions
): Internals => {
  const texts = mergeAssetTexts(options.texts);
  const { db } = data;
  const store = (table: keyof Stores): Store =>
    createStore(data, ASSET_TABLES[table]);
  const timeZone =
    options.timeZone ?? readCompany(data)?.time_zone ?? "Europe/Istanbul";
  const dayOf = (instant: string): string =>
    instantToZonedTime(Date.parse(instant), { timeZone }).date;
  const now = (): string => data.now();
  const assetFail: Internals["fail"] = (reason, failOptions) => {
    throw assetError(texts, reason, failOptions);
  };
  return {
    data,
    db,
    texts,
    sequences: createSequences(data),
    stores: {
      type: store("type"),
      typeRevision: store("typeRevision"),
      object: store("object"),
      ownership: store("ownership"),
      meterReading: store("meterReading"),
      planPreset: store("planPreset"),
      planRule: store("planRule"),
      planCompletion: store("planCompletion"),
      countable: store("countable"),
      occupancy: store("occupancy"),
    },
    fields: options.customFields ?? createCustomFieldStore(data),
    timeZone,
    emit: (event) => options.onEvent?.(event),
    workOrderCount: options.workOrderCount ?? null,
    get: <T>(sql: string, ...params: SqlValue[]) =>
      db.prepare(sql).get(...params) as T | undefined,
    all: <T>(sql: string, ...params: SqlValue[]) =>
      db.prepare(sql).all(...params) as T[],
    fail: assetFail,
    refuseAll: (issues) => {
      if (issues.length > 0)
        throw invalidFields(issues, texts.common.saveFailed);
    },
    versionOf: (given) =>
      given ?? assetFail("common.versionRequired", { field: "version" }),
    now,
    dayOf,
    today: () => dayOf(now()),
  };
};

/** SQLite's 0 and 1 as a boolean. */
const bool = (value: unknown): boolean => value === 1;

/**
 * A JSON column's value: the module's JSON columns it reads are `NOT NULL` and held by
 * `json_valid` CHECK constraints.
 */
const parseJson = (text: unknown): unknown =>
  JSON.parse(text as string) as unknown;

/** Trimmed text; adds `empty` when it is blank (a required text), `long` past `max`. */
const checkText = (
  issues: Issues,
  field: string,
  value: string | undefined,
  { max, empty, long }: { max: number; empty?: string; long: string }
): string => {
  const text = (value ?? "").trim();
  if (empty !== undefined && text === "")
    issues.push({ field, message: empty });
  else if (text.length > max)
    issues.push({ field, message: fillText(long, { max }) });
  return text;
};

/** A whole number in a range (null allowed when `nullable`); adds an issue otherwise. */
const checkInteger = (
  x: Internals,
  issues: Issues,
  field: string,
  value: number | null | undefined,
  {
    min,
    max,
    label,
    nullable,
  }: {
    min: number;
    max: number;
    label: string;
    nullable: boolean;
  }
): number | null => {
  if (value === null || value === undefined) {
    if (nullable) return null;
  } else if (Number.isSafeInteger(value) && value >= min && value <= max)
    return value;
  issues.push({
    field,
    message: fillText(x.texts.common.wholeNumber, { label, min, max }),
  });
  return null;
};

/** A calendar day (`YYYY-MM-DD`); adds an issue otherwise. */
const checkDate = (
  x: Internals,
  issues: Issues,
  field: string,
  value: string | null | undefined,
  nullable = false
): string | null => {
  if ((value === null || value === undefined) && nullable) return null;
  if (isCalendarDate(value)) return value;
  issues.push({ field, message: x.texts.common.dateInvalid });
  return null;
};

/** An instant (ISO 8601 UTC); adds an issue otherwise. */
const checkInstant = (
  x: Internals,
  issues: Issues,
  field: string,
  value: string
): string => {
  if (!isInstant(value))
    issues.push({ field, message: x.texts.common.instantInvalid });
  return value;
};

const REF_TYPE = /^[a-z][a-z0-9]{0,23}\.[a-z][a-z0-9_]{0,38}$/;

/** A polymorphic reference (`party.account` + a UUIDv7); adds an issue otherwise. */
const checkRef = (
  x: Internals,
  issues: Issues,
  field: string,
  value: { readonly type?: string; readonly id: string } | null | undefined,
  defaultType?: string
): Ref | null => {
  if (value === null || value === undefined) return null;
  const type = value.type ?? defaultType ?? "";
  if (REF_TYPE.test(type) && type.length <= LIMITS.refType && isId(value.id))
    return { type, id: value.id };
  issues.push({ field, message: x.texts.common.refInvalid });
  return null;
};

/** An optional id of another package's record (a branch); adds an issue otherwise. */
const checkId = (
  issues: Issues,
  field: string,
  value: string | null | undefined,
  message: string
): string | null => {
  if (value === null || value === undefined) return null;
  if (isId(value)) return value;
  issues.push({ field, message });
  return null;
};

/** A reference read back from its two columns. */
const refOf = (type: unknown, id: unknown): Ref | null =>
  typeof type === "string" && typeof id === "string" ? { type, id } : null;

export {
  bool,
  checkDate,
  checkId,
  checkInstant,
  checkInteger,
  checkRef,
  checkText,
  makeInternals,
  parseJson,
  refOf,
};
export type { AssetServiceOptions, Internals, Issues, WorkOrderCountQuery };
