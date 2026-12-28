import { deleteFromSearchIndex, ftsQuery } from "@handijitcom/data";

import { isNoIdentity, lookupKeys } from "@handijitcom/domain-asset";
import type { ObjectId } from "@handijitcom/domain-asset";

import type { Internals } from "./context";

/** The full-text index of the objects (`asset_object_fts`). */
type ObjectSearch = {
  /** Writes an object's words again (or takes it out when it is gone). */
  index: (objectId: ObjectId) => void;
  /**
   * The objects a query finds, best first: an exact code, second code or label code first
   * (spaces or not), then the words (each word a word's beginning, Turkish letters folded);
   * null when nothing is searchable.
   */
  match: (query: string, limit?: number) => ObjectId[] | null;
  /** Objects whose code, second code or label code is exactly what was typed; none for "yok". */
  exact: (query: string) => ObjectId[];
  /** Empties the index and writes every live object again; answers how many. */
  rebuild: () => number;
};

const createObjectSearch = (x: Internals): ObjectSearch => {
  const { db } = x;

  const rowidOf = (objectId: string): number | undefined =>
    x.get<{ rowid: number }>(
      "SELECT rowid FROM asset_search_row WHERE object_id = ?",
      objectId
    )?.rowid;

  const index = (objectId: ObjectId): void => {
    const row = x.get<{ search: string }>(
      "SELECT search FROM asset_object WHERE id = ? AND deleted_at IS NULL",
      objectId
    );
    let rowid = rowidOf(objectId);
    if (rowid !== undefined)
      deleteFromSearchIndex(
        x.all,
        "DELETE FROM asset_object_fts WHERE rowid = ?",
        rowid
      );
    if (row === undefined) return;
    rowid ??= (
      x.get<{ rowid: number }>(
        "INSERT INTO asset_search_row (object_id) VALUES (?) RETURNING rowid",
        objectId
      ) as { rowid: number }
    ).rowid;
    db.prepare("INSERT INTO asset_object_fts (rowid, text) VALUES (?, ?)").run(
      rowid,
      row.search
    );
  };

  const exact = (query: string): ObjectId[] => {
    // "yok" is the number of no device, though an old record may hold the word.
    if (isNoIdentity(query)) return [];
    const keys = lookupKeys(query);
    const marks = keys.map(() => "?").join(", ");
    return x
      .all<{ id: string }>(
        `SELECT id FROM asset_object WHERE deleted_at IS NULL
           AND (code_key IN (${marks}) OR second_code_key IN (${marks}) OR label_code_key IN (${marks}))
         ORDER BY code_key, id`,
        ...keys,
        ...keys,
        ...keys
      )
      .map((row) => row.id as ObjectId);
  };

  const match = (query: string, limit = 5000): ObjectId[] | null => {
    const fts = ftsQuery(query);
    if (fts === null) return null;
    const found = x
      .all<{ id: string }>(
        `SELECT r.object_id AS id FROM asset_object_fts f JOIN asset_search_row r ON r.rowid = f.rowid
         WHERE asset_object_fts MATCH ? ORDER BY f.rank LIMIT ?`,
        fts,
        limit
      )
      .map((row) => row.id as ObjectId);
    return [...new Set([...exact(query), ...found])].slice(0, limit);
  };

  const rebuild = (): number =>
    x.data.transaction(() => {
      deleteFromSearchIndex(x.all, "DELETE FROM asset_object_fts");
      db.exec("DELETE FROM asset_search_row");
      const ids = x.all<{ id: string }>(
        "SELECT id FROM asset_object WHERE deleted_at IS NULL ORDER BY id"
      );
      for (const { id } of ids) index(id as ObjectId);
      return ids.length;
    });

  return { index, match, exact, rebuild };
};

export { createObjectSearch };
export type { ObjectSearch };
