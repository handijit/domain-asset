import { fillText } from "@handijitcom/app-kit";
import { buildTree } from "@handijitcom/data";
import type { Row, TreeNode } from "@handijitcom/data";
import { createTree } from "@handijitcom/data/sqlite";
import type { SqlValue } from "@handijitcom/data/sqlite";
import {
  customValuesPatch,
  parseCustomValues,
  validateCustomValues,
} from "@handijitcom/domain-custom-field";
import { customValueTaken } from "@handijitcom/domain-custom-field/sqlite";

import {
  ageOn,
  DEFAULT_AGE_MONTHS,
  identityKey,
  isNoIdentity,
  isPlanRegion,
  LIMITS,
  monthsWindow,
  normalizeIdentity,
  OBJECT_STATUSES,
} from "@handijitcom/domain-asset";
import type {
  AssetType,
  ObjectAge,
  ObjectDetail,
  ObjectId,
  ObjectInput,
  ObjectListInput,
  ObjectListRow,
  ObjectPage,
  PlanRegion,
} from "@handijitcom/domain-asset";

import {
  checkDate,
  checkId,
  checkInteger,
  checkRef,
  checkText,
  parseJson,
  refOf,
} from "./context";
import type { Internals, Issues } from "./context";
import { lastTrustedReading } from "./meters";
import { holdersOn } from "./ownership";
import { toObject } from "./rows";
import type { ObjectSearch } from "./search";
import type { TypesPart } from "./types";

/** A node of the object tree (`objects.tree`). */
type ObjectNode = TreeNode<ObjectListRow>;

/** What `objects.assignLabels` gave each object. */
type LabelAssignment = { readonly id: ObjectId; readonly labelCode: string };

/** One object's place on its parent's floor plan (`objects.placeOnPlan`); null takes it off. */
type PlanPlacement = {
  readonly id: ObjectId;
  /** The version read, for the optimistic lock (ORTAK §3). */
  readonly version: number;
  readonly region: PlanRegion | null;
};

/** The part of the service over objects (`objects`). */
type ObjectsPart = {
  /**
   * Saves an object: its identity normalized and unique within its type, its parent in the tree
   * (never a cycle), its custom values checked against its type's fields (`custom` absent keeps
   * the stored values; given, it is the full set a form shows). Answers its id.
   */
  readonly save: (input: ObjectInput) => ObjectId;
  /** An object with its type, path, today's owner and tenant and last reading; null when gone. */
  readonly get: (id: ObjectId) => ObjectDetail | null;
  /** A page of objects, by code; with `query`, best match first. */
  readonly list: (input?: ObjectListInput) => ObjectPage;
  /** The live objects whose code, second code or label code is exactly what was typed. */
  readonly lookup: (code: string) => ObjectId[];
  /** The tree under `rootId` (every top object when absent), children by code. */
  readonly tree: (options?: {
    readonly rootId?: ObjectId;
    readonly branchIds?: readonly string[] | null;
  }) => ObjectNode[];
  /** Moves an object under another (null: to the top); refuses a cycle. */
  readonly move: (
    id: ObjectId,
    version: number,
    parentId: ObjectId | null
  ) => void;
  /** Soft-deletes an object without live children; its history stays. */
  readonly remove: (id: ObjectId, version: number) => void;
  /**
   * Gives label codes from the file's `asset.label` number series (`ET000001`, the node's
   * number prefix first) to the objects that have none (every one given with `overwrite`), for a
   * bulk label print. Answers what each object got, in the order given.
   */
  readonly assignLabels: (
    ids: readonly ObjectId[],
    options?: {
      readonly prefix?: string;
      readonly width?: number;
      readonly overwrite?: boolean;
    }
  ) => LabelAssignment[];
  /**
   * Places objects on their parent's floor plan image in one transaction (a floor plan save:
   * every region the user drew). Each region is checked; any wrong one refuses them all.
   */
  readonly placeOnPlan: (placements: readonly PlanPlacement[]) => void;
  /**
   * An object's age on `on` (default today) from its day in service, and its work order count
   * over the last `months` months (default 24) through the program's work order count port;
   * null when the object is gone.
   */
  readonly age: (
    id: ObjectId,
    options?: { readonly on?: string; readonly months?: number }
  ) => ObjectAge | null;
  /** Ids a search finds, best first; null when nothing is searchable. */
  readonly search: (query: string, limit?: number) => ObjectId[] | null;
  /** Writes every live object into the search index again (after a sync); answers how many. */
  readonly rebuildSearch: () => number;
};

const LIST_SQL = `SELECT o.*, t.code AS type_code, t.name AS type_name, p.name AS parent_name
  FROM asset_object o JOIN asset_type t ON t.id = o.type_id
  LEFT JOIN asset_object p ON p.id = o.parent_id`;

const toListRow = (row: Row): ObjectListRow => ({
  ...toObject(row),
  typeCode: row.type_code as string,
  typeName: row.type_name as string,
  parentName: row.parent_name as string | null,
});

const LABEL_PREFIX = /^[A-Z0-9]{0,8}$/;

const createObjects = (
  x: Internals,
  types: TypesPart,
  search: ObjectSearch
): ObjectsPart => {
  const { texts } = x;
  const words = texts.objects;
  const store = x.stores.object;
  const tree = createTree(x.db, {
    table: "asset_object",
    cycleText: words.cycle,
  });

  const require = (id: string): Row =>
    store.get(id) ?? x.fail("objects.notFound");

  const listRows = (where: string[], params: SqlValue[], tail = ""): Row[] =>
    x.all<Row>(
      `${LIST_SQL} WHERE ${["o.deleted_at IS NULL", ...where].join(" AND ")} ${tail}`,
      ...params
    );

  /**
   * The identity value of an object, checked: normalized, required, short enough, unique. Where it
   * may be left out, the words for "none" leave it out, so no two of them meet.
   */
  const identity = (
    issues: Issues,
    field: string,
    value: string | null | undefined,
    spec: { label: string; compact: boolean },
    required: boolean,
    unique: {
      column: string;
      typeId: string;
      exceptId: string | null;
      taken: string;
    } | null
  ): string | null => {
    const text = normalizeIdentity(value ?? "", spec.compact);
    if (text === "" || (!required && isNoIdentity(text))) {
      if (required)
        issues.push({
          field,
          message: fillText(words.codeRequired, { label: spec.label }),
        });
      return null;
    }
    if (text.length > LIMITS.code)
      issues.push({
        field,
        message: fillText(words.codeTooLong, {
          label: spec.label,
          max: LIMITS.code,
        }),
      });
    else if (
      unique !== null &&
      x.get(
        `SELECT 1 AS found FROM asset_object WHERE type_id = ? AND ${unique.column} = ?
           AND deleted_at IS NULL AND id IS NOT ? LIMIT 1`,
        unique.typeId,
        identityKey(text),
        unique.exceptId
      ) !== undefined
    )
      issues.push({
        field,
        message: fillText(unique.taken, { label: spec.label }),
      });
    return text;
  };

  /** A region as its column holds it (canonical JSON), checked; adds an issue otherwise. */
  const checkRegion = (
    issues: Issues,
    field: string,
    value: PlanRegion | null
  ): string | null => {
    if (value === null) return null;
    if (isPlanRegion(value))
      return JSON.stringify({
        points: value.points.map(([px, py]) => [px, py]),
      });
    issues.push({ field, message: words.planRegionInvalid });
    return null;
  };

  /** A stored region as the input gives it, so a save that leaves it out keeps it. */
  const storedRegion = (row: Row | undefined): PlanRegion | null =>
    row === undefined || row.plan_region === null
      ? null
      : (parseJson(row.plan_region) as PlanRegion);

  const save = (input: ObjectInput): ObjectId =>
    x.data.transaction(() => {
      const row = input.id === null ? undefined : require(input.id);
      const issues: Issues = [];
      const type: AssetType | null = types.get(input.typeId);
      if (type === null) x.fail("objects.typeRequired", { field: "typeId" });
      if (row !== undefined && row.type_id !== input.typeId)
        issues.push({ field: "typeId", message: words.typeFixed });
      const exceptId = (row?.id as string | undefined) ?? null;
      // What the input leaves out keeps its stored value (a new object: its default).
      const stored = (column: string, fallback: unknown): unknown =>
        row === undefined ? fallback : row[column];
      const code = identity(
        issues,
        "code",
        input.code,
        type.identity.code,
        type.identity.code.optional !== true,
        {
          column: "code_key",
          typeId: type.id,
          exceptId,
          taken: words.codeTaken,
        }
      );
      const secondSpec = type.identity.second;
      const second =
        secondSpec === null
          ? null
          : identity(
              issues,
              "secondCode",
              input.secondCode === undefined
                ? (stored("second_code", null) as string | null)
                : input.secondCode,
              secondSpec,
              secondSpec.required,
              secondSpec.unique
                ? {
                    column: "second_code_key",
                    typeId: type.id,
                    exceptId,
                    taken: words.secondTaken,
                  }
                : null
            );
      const name = checkText(
        issues,
        "name",
        input.name ?? (stored("name", "") as string),
        {
          max: LIMITS.name,
          long: words.nameTooLong,
        }
      );
      const status = input.status ?? (stored("status", "active") as string);
      if (!(OBJECT_STATUSES as readonly string[]).includes(status))
        issues.push({ field: "status", message: words.statusInvalid });
      const branchId = checkId(
        issues,
        "branchId",
        input.branchId === undefined
          ? (stored("branch_id", null) as string | null)
          : input.branchId,
        texts.common.branchInvalid
      );
      const capacity = checkInteger(
        x,
        issues,
        "capacity",
        input.capacity === undefined
          ? (stored("capacity", null) as number | null)
          : input.capacity,
        {
          min: 0,
          max: LIMITS.capacity,
          label: words.capacity,
          nullable: true,
        }
      );
      const place = checkRef(
        x,
        issues,
        "place",
        input.place === undefined
          ? refOf(stored("place_type", null), stored("place_id", null))
          : input.place
      );
      const note = checkText(
        issues,
        "note",
        input.note ?? (stored("note", "") as string),
        {
          max: LIMITS.note,
          long: texts.common.noteTooLong,
        }
      );
      const inServiceOn = checkDate(
        x,
        issues,
        "inServiceOn",
        input.inServiceOn === undefined
          ? (stored("in_service_on", null) as string | null)
          : input.inServiceOn,
        true
      );
      if (inServiceOn !== null && inServiceOn > x.today())
        issues.push({ field: "inServiceOn", message: words.inServiceFuture });
      const meterFactor = checkInteger(
        x,
        issues,
        "meterFactor",
        input.meterFactor === undefined
          ? (stored("meter_factor", null) as number | null)
          : input.meterFactor,
        {
          min: 1,
          max: LIMITS.meterFactor,
          label: words.meterFactor,
          nullable: true,
        }
      );
      if (meterFactor !== null && type.meterUnit === null)
        issues.push({
          field: "meterFactor",
          message: words.meterFactorNoMeter,
        });
      const planRegion = checkRegion(
        issues,
        "planRegion",
        input.planRegion === undefined ? storedRegion(row) : input.planRegion
      );
      const parentId =
        input.parentId === undefined
          ? (stored("parent_id", null) as ObjectId | null)
          : input.parentId;
      if (parentId !== null) {
        if (store.get(parentId) === undefined)
          issues.push({ field: "parentId", message: words.parentMissing });
        else if (exceptId !== null && tree.wouldCycle(exceptId, parentId))
          issues.push({ field: "parentId", message: words.cycle });
      }
      const fields = types.fields(type.id);
      const previous = parseCustomValues(
        (row?.custom_json as string | undefined) ?? "{}"
      );
      let values = previous;
      if (input.custom !== undefined || row === undefined) {
        const result = validateCustomValues(fields, input.custom ?? {}, {
          previous,
          isTaken: (field, value) =>
            customValueTaken(x.db, {
              table: "asset_object",
              column: "custom_json",
              field,
              value: value as string,
              exceptId,
              where: { sql: "type_id = ?", params: [type.id] },
            }),
        });
        if (result.ok) values = result.values;
        else
          for (const [key, message] of Object.entries(result.errors))
            issues.push({ field: `custom.${key}`, message });
      }
      x.refuseAll(issues);
      const revision = types.revise(type.id);
      const columns = {
        type_id: type.id,
        parent_id: parentId,
        code: code ?? "",
        code_key: identityKey(code ?? ""),
        second_code: second,
        second_code_key: second === null ? null : identityKey(second),
        name,
        status,
        branch_id: branchId,
        capacity,
        place_type: place?.type ?? null,
        place_id: place?.id ?? null,
        note,
        in_service_on: inServiceOn,
        meter_factor: meterFactor,
        plan_region: planRegion,
        field_revision: revision,
        ...customValuesPatch(fields, values),
      };
      const saved =
        row === undefined
          ? store.insert(columns)
          : store.update(row.id as string, x.versionOf(input.version), columns);
      const id = saved.id as ObjectId;
      search.index(id);
      x.emit({
        type: "asset.object.saved",
        objectId: id,
        isNew: row === undefined,
      });
      return id;
    });

  const get = (id: ObjectId): ObjectDetail | null => {
    const row = listRows(["o.id = ?"], [id])[0];
    if (row === undefined) return null;
    const object = toListRow(row);
    const type = types.get(object.typeId) as AssetType;
    const ancestors = tree.ancestors(id);
    const names = new Map(
      ancestors.length === 0
        ? []
        : x
            .all<{ id: string; name: string; code: string }>(
              `SELECT id, name, code FROM asset_object WHERE id IN (${ancestors.map(() => "?").join(", ")})`,
              ...ancestors
            )
            .map((item) => [item.id, item.name === "" ? item.code : item.name])
    );
    const today = x.today();
    const holders = holdersOn(x, id, today);
    return {
      ...object,
      type,
      path: ancestors.map((ancestor) => ({
        id: ancestor as ObjectId,
        name: names.get(ancestor) as string,
      })),
      owner: holders.owner,
      tenant: holders.tenant,
      lastReading: lastTrustedReading(x, id),
      fields: types.fields(type.id),
    };
  };

  const list = (input: ObjectListInput = {}): ObjectPage => {
    const where: string[] = [];
    const params: SqlValue[] = [];
    const inList = (column: string, values: readonly string[]): void => {
      where.push(
        values.length === 0
          ? "0"
          : `${column} IN (${values.map(() => "?").join(", ")})`
      );
      params.push(...values);
    };
    if (input.typeIds !== undefined) inList("o.type_id", input.typeIds);
    if (input.statuses !== undefined) inList("o.status", input.statuses);
    if (input.placeIds !== undefined) inList("o.place_id", input.placeIds);
    if (input.inServiceBefore !== undefined) {
      where.push("o.in_service_on <= ?");
      params.push(input.inServiceBefore);
    }
    if (input.parentId !== undefined) {
      where.push(
        input.parentId === null ? "o.parent_id IS NULL" : "o.parent_id = ?"
      );
      if (input.parentId !== null) params.push(input.parentId);
    }
    const branchIds = input.branchIds ?? null;
    if (branchIds !== null) {
      where.push(
        `(o.branch_id IS NULL${branchIds.map(() => " OR o.branch_id = ?").join("")})`
      );
      params.push(...branchIds);
    }
    const limit = Math.min(
      Math.max(1, Math.trunc(input.limit ?? 100)),
      LIMITS.listLimit
    );
    const offset = Math.max(0, Math.trunc(input.offset ?? 0));
    const found =
      input.query === undefined ? null : search.match(input.query, 5000);
    if (found !== null) {
      const rank = new Map(found.map((id, index) => [id, index]));
      const rows = (
        found.length === 0
          ? []
          : listRows(
              [...where, `o.id IN (${found.map(() => "?").join(", ")})`],
              [...params, ...found]
            )
      ).sort(
        (a, b) =>
          (rank.get(a.id as ObjectId) as number) -
          (rank.get(b.id as ObjectId) as number)
      );
      return {
        rows: rows.slice(offset, offset + limit).map(toListRow),
        total: rows.length,
      };
    }
    const total = (
      x.get<{ total: number }>(
        `SELECT count(*) AS total FROM asset_object o WHERE ${["o.deleted_at IS NULL", ...where].join(" AND ")}`,
        ...params
      ) as { total: number }
    ).total;
    return {
      rows: x
        .all<Row>(
          `${LIST_SQL} WHERE ${["o.deleted_at IS NULL", ...where].join(" AND ")}
           ORDER BY o.code_key, o.id LIMIT ? OFFSET ?`,
          ...params,
          limit,
          offset
        )
        .map(toListRow),
      total,
    };
  };

  const treeOf = (
    options: { rootId?: ObjectId; branchIds?: readonly string[] | null } = {}
  ): ObjectNode[] => {
    const where: string[] = [];
    const params: SqlValue[] = [];
    if (options.rootId !== undefined) {
      const ids = [options.rootId, ...tree.descendants(options.rootId)];
      where.push(`o.id IN (${ids.map(() => "?").join(", ")})`);
      params.push(...ids);
    }
    const branchIds = options.branchIds ?? null;
    if (branchIds !== null) {
      where.push(
        `(o.branch_id IS NULL${branchIds.map(() => " OR o.branch_id = ?").join("")})`
      );
      params.push(...branchIds);
    }
    // A row whose parent is left out (another branch, above the root) becomes a top row.
    return buildTree(
      listRows(where, params, "ORDER BY o.code_key, o.id").map(toListRow),
      {
        id: (row) => row.id,
        parent: (row) => row.parentId,
      }
    );
  };

  const move = (
    id: ObjectId,
    version: number,
    parentId: ObjectId | null
  ): void =>
    x.data.transaction(() => {
      require(id);
      if (parentId !== null && store.get(parentId) === undefined)
        x.fail("objects.parentMissing", { field: "parentId" });
      if (tree.wouldCycle(id, parentId))
        x.fail("objects.cycle", { field: "parentId" });
      store.update(id, version, { parent_id: parentId });
      x.emit({ type: "asset.object.saved", objectId: id, isNew: false });
    });

  const remove = (id: ObjectId, version: number): void =>
    x.data.transaction(() => {
      require(id);
      if (
        x.get(
          "SELECT 1 AS found FROM asset_object WHERE parent_id = ? AND deleted_at IS NULL LIMIT 1",
          id
        ) !== undefined
      )
        x.fail("objects.hasChildren");
      x.emit({
        type: "asset.object.removing",
        objectId: id,
        refuse: (message) =>
          x.fail("objects.removeRefused", {
            ...(message.trim() === "" ? {} : { message }),
          }),
      });
      store.remove(id, version);
      search.index(id);
      x.emit({ type: "asset.object.removed", objectId: id });
    });

  const assignLabels: ObjectsPart["assignLabels"] = (ids, options = {}) =>
    x.data.transaction(() => {
      if (ids.length > LIMITS.labelBatch)
        x.fail("objects.labelBatch", {
          values: { max: LIMITS.labelBatch },
          field: "ids",
        });
      const prefix = options.prefix ?? "ET";
      if (!LABEL_PREFIX.test(prefix))
        x.fail("objects.labelPrefix", { field: "prefix" });
      const width = Math.min(Math.max(1, Math.trunc(options.width ?? 6)), 12);
      const result: LabelAssignment[] = [];
      for (const id of ids) {
        const row = require(id);
        let labelCode = row.label_code as string | null;
        if (labelCode === null || options.overwrite === true) {
          do {
            labelCode = x.sequences.next("asset.label", { prefix, width }).text;
          } while (
            x.get(
              "SELECT 1 AS found FROM asset_object WHERE label_code_key = ? AND deleted_at IS NULL",
              identityKey(labelCode)
            ) !== undefined
          );
          store.update(id, row.version as number, {
            label_code: labelCode,
            label_code_key: identityKey(labelCode),
          });
          search.index(id);
        }
        result.push({ id, labelCode });
      }
      return result;
    });

  const placeOnPlan = (placements: readonly PlanPlacement[]): void =>
    x.data.transaction(() => {
      if (placements.length > LIMITS.batch)
        x.fail("objects.batch", {
          values: { max: LIMITS.batch },
          field: "placements",
        });
      for (const placement of placements) require(placement.id);
      const issues: Issues = [];
      const regions = placements.map((placement, index) =>
        checkRegion(issues, `placements.${index}.region`, placement.region)
      );
      x.refuseAll(issues);
      placements.forEach((placement, index) => {
        store.update(placement.id, x.versionOf(placement.version), {
          plan_region: regions[index] as string | null,
        });
        x.emit({
          type: "asset.object.saved",
          objectId: placement.id,
          isNew: false,
        });
      });
    });

  const age: ObjectsPart["age"] = (id, options = {}) => {
    const row = store.get(id);
    if (row === undefined) return null;
    const issues: Issues = [];
    const on = checkDate(x, issues, "on", options.on ?? x.today()) as string;
    const months = checkInteger(
      x,
      issues,
      "months",
      options.months ?? DEFAULT_AGE_MONTHS,
      {
        min: 1,
        max: LIMITS.ageMonths,
        label: words.ageMonths,
        nullable: false,
      }
    ) as number;
    x.refuseAll(issues);
    const inServiceOn = row.in_service_on as string | null;
    const span = inServiceOn === null ? null : ageOn(inServiceOn, on);
    const window = monthsWindow(on, months);
    let count: number | null = null;
    if (x.workOrderCount !== null) {
      count = x.workOrderCount({ objectId: id, ...window });
      if (!Number.isSafeInteger(count) || count < 0)
        throw new TypeError(
          `domain-asset: workOrderCount must answer a whole number of 0 or more, received ${String(count)}`
        );
    }
    return {
      objectId: id,
      on,
      inServiceOn,
      years: span?.years ?? null,
      months: span?.months ?? null,
      days: span?.days ?? null,
      workOrders: { ...window, count },
    };
  };

  return {
    save,
    get,
    list,
    lookup: search.exact,
    tree: treeOf,
    move,
    remove,
    assignLabels,
    placeOnPlan,
    age,
    search: search.match,
    rebuildSearch: search.rebuild,
  };
};

export { createObjects };
export type { LabelAssignment, ObjectNode, ObjectsPart, PlanPlacement };
