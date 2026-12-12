import type { Row } from "@handijitcom/data";
import { addDays } from "@handijitcom/date";

import {
  DEFAULT_PARTY_TYPE,
  LIMITS,
  OWNERSHIP_ROLES,
  SECOND_ROLES,
} from "@handijitcom/domain-asset";
import type {
  ObjectId,
  Ownership,
  OwnershipId,
  OwnershipInput,
  OwnershipRole,
} from "@handijitcom/domain-asset";

import { checkDate, checkRef, checkText } from "./context";
import type { Internals, Issues } from "./context";
import { toOwnership } from "./rows";

/** Who holds an object on a day. */
type Holders = {
  readonly owner: Ownership | null;
  readonly tenant: Ownership | null;
};

/** The part of the service over the ownership history (`ownership`). */
type OwnershipPart = {
  /**
   * Opens or changes a row. A new open row of a role closes the open row of that role that
   * began before it on the day before (a transfer: the old owner's row ends, the new one's
   * begins); any other overlap of the role's rows is refused. Answers the row's id.
   */
  readonly save: (input: OwnershipInput) => OwnershipId;
  /** Ends a row on its last day (included). */
  readonly close: (id: OwnershipId, version: number, toDate: string) => void;
  /** Soft-deletes a row entered by mistake. */
  readonly remove: (id: OwnershipId, version: number) => void;
  readonly get: (id: OwnershipId) => Ownership | null;
  /** The object's rows, the latest first, of one role or both. */
  readonly history: (
    objectId: ObjectId,
    options?: { readonly role?: OwnershipRole }
  ) => Ownership[];
  /** Who holds the object on a day (default today): derived, never stored. */
  readonly current: (
    objectId: ObjectId,
    options?: { readonly on?: string }
  ) => Holders;
  /**
   * The rows naming a party as the holder or the second person (a customer's vehicles, the
   * cars a driver uses), on a day when `on` is given, else all of them; the latest first.
   */
  readonly byParty: (
    partyId: string,
    options?: { readonly on?: string }
  ) => Ownership[];
};

const ACTIVE_ON = "from_date <= ? AND (to_date IS NULL OR to_date >= ?)";

/** Who holds the object on `day`: for each role the row that began last. */
const holdersOn = (x: Internals, objectId: string, day: string): Holders => {
  const rows = x.all<Row>(
    `SELECT * FROM asset_ownership WHERE object_id = ? AND deleted_at IS NULL AND ${ACTIVE_ON}
     ORDER BY from_date DESC, created_at DESC`,
    objectId,
    day,
    day
  );
  const of = (role: OwnershipRole): Ownership | null => {
    const row = rows.find((item) => item.role === role);
    return row === undefined ? null : toOwnership(row);
  };
  return { owner: of("owner"), tenant: of("tenant") };
};

const createOwnership = (x: Internals): OwnershipPart => {
  const { texts } = x;
  const words = texts.ownership;
  const store = x.stores.ownership;

  const require = (id: string): Row =>
    store.get(id) ?? x.fail("ownership.notFound");

  const save = (input: OwnershipInput): OwnershipId =>
    x.data.transaction(() => {
      const row = input.id === null ? undefined : require(input.id);
      const issues: Issues = [];
      // What a change leaves out keeps its stored value.
      const before = row === undefined ? null : toOwnership(row);
      if (x.stores.object.get(input.objectId) === undefined)
        x.fail("objects.notFound", { field: "objectId" });
      if (row !== undefined && row.object_id !== input.objectId)
        issues.push({ field: "objectId", message: words.objectFixed });
      if (!(OWNERSHIP_ROLES as readonly string[]).includes(input.role))
        issues.push({ field: "role", message: words.roleInvalid });
      const party = checkRef(
        x,
        issues,
        "party",
        input.party,
        DEFAULT_PARTY_TYPE
      );
      if ((input.party as unknown) === null || input.party === undefined)
        issues.push({ field: "party", message: words.partyRequired });
      const second = checkRef(
        x,
        issues,
        "second",
        input.second === undefined ? before?.second : input.second,
        DEFAULT_PARTY_TYPE
      );
      const secondRole =
        (input.second === undefined ? before?.second : input.second)?.role ??
        null;
      if (
        second !== null &&
        !(SECOND_ROLES as readonly string[]).includes(secondRole as string)
      )
        issues.push({ field: "second.role", message: words.secondRoleInvalid });
      const partyName = checkText(
        issues,
        "partyName",
        input.partyName ?? before?.partyName,
        {
          max: LIMITS.name,
          long: texts.common.nameTooLong,
        }
      );
      const secondName = checkText(
        issues,
        "secondName",
        input.secondName ?? before?.secondName,
        {
          max: LIMITS.name,
          long: texts.common.nameTooLong,
        }
      );
      const note = checkText(issues, "note", input.note ?? before?.note, {
        max: LIMITS.note,
        long: texts.common.noteTooLong,
      });
      const from = checkDate(x, issues, "fromDate", input.fromDate);
      const to = checkDate(
        x,
        issues,
        "toDate",
        input.toDate === undefined ? before?.toDate : input.toDate,
        true
      );
      if (from !== null && to !== null && to < from)
        issues.push({ field: "toDate", message: words.rangeInvalid });
      x.refuseAll(issues);
      const start = from as string;
      const others = x.all<Record<string, unknown>>(
        `SELECT * FROM asset_ownership WHERE object_id = ? AND role = ? AND deleted_at IS NULL AND id IS NOT ?`,
        input.objectId,
        input.role,
        (row?.id as string | undefined) ?? null
      );
      if (row === undefined && to === null)
        for (const other of others)
          if (other.to_date === null && (other.from_date as string) < start) {
            const end = addDays(start, -1);
            store.update(other.id as string, other.version as number, {
              to_date: end,
            });
            other.to_date = end;
          }
      const end = to ?? "9999-12-31";
      if (
        others.some(
          (other) =>
            (other.from_date as string) <= end &&
            start <= ((other.to_date as string | null) ?? "9999-12-31")
        )
      )
        x.fail("ownership.overlap", {
          values: { role: words.roles[input.role] },
          field: "fromDate",
        });
      const columns = {
        object_id: input.objectId,
        role: input.role,
        party_type: party?.type,
        party_id: party?.id,
        party_name: partyName,
        second_type: second?.type ?? null,
        second_id: second?.id ?? null,
        second_role: second === null ? null : secondRole,
        second_name: second === null ? "" : secondName,
        from_date: start,
        to_date: to,
        note,
      };
      const saved =
        row === undefined
          ? store.insert(columns)
          : store.update(row.id as string, x.versionOf(input.version), columns);
      x.emit({
        type: "asset.ownership.saved",
        ownershipId: saved.id as OwnershipId,
        objectId: input.objectId,
      });
      return saved.id as OwnershipId;
    });

  const close = (id: OwnershipId, version: number, toDate: string): void =>
    x.data.transaction(() => {
      const row = require(id);
      const issues: Issues = [];
      const to = checkDate(x, issues, "toDate", toDate);
      if (to !== null && to < (row.from_date as string))
        issues.push({ field: "toDate", message: words.rangeInvalid });
      x.refuseAll(issues);
      store.update(id, version, { to_date: to });
      x.emit({
        type: "asset.ownership.saved",
        ownershipId: id,
        objectId: row.object_id as ObjectId,
      });
    });

  const remove = (id: OwnershipId, version: number): void =>
    x.data.transaction(() => {
      require(id);
      store.remove(id, version);
    });

  const get = (id: OwnershipId): Ownership | null => {
    const row = store.get(id);
    return row === undefined ? null : toOwnership(row);
  };

  const history: OwnershipPart["history"] = (objectId, options = {}) =>
    store
      .list({
        where:
          options.role === undefined
            ? "object_id = ?"
            : "object_id = ? AND role = ?",
        params:
          options.role === undefined ? [objectId] : [objectId, options.role],
        orderBy: "from_date DESC, created_at DESC",
      })
      .map(toOwnership);

  const current: OwnershipPart["current"] = (objectId, options = {}) =>
    holdersOn(x, objectId, options.on ?? x.today());

  const byParty: OwnershipPart["byParty"] = (partyId, options = {}) =>
    store
      .list({
        where: `(party_id = ? OR second_id = ?)${options.on === undefined ? "" : ` AND ${ACTIVE_ON}`}`,
        params:
          options.on === undefined
            ? [partyId, partyId]
            : [partyId, partyId, options.on, options.on],
        orderBy: "from_date DESC, created_at DESC",
      })
      .map(toOwnership);

  return { save, close, remove, get, history, current, byParty };
};

export { createOwnership, holdersOn };
export type { Holders, OwnershipPart };
