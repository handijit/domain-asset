import { ftsQuery } from "@handijitcom/data";
import type { SqlValue } from "@handijitcom/data/sqlite";

import { lookupKeys } from "@handijitcom/domain-asset";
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
  /** Objects whose code, second code or label code is exactly what was typed. */
  exact: (query: string) => ObjectId[];
  /** Empties the index and writes every live object again; answers how many. */
  rebuild: () => number;
};

const createObjectSearch = (x: Internals): ObjectSearch => {
  const { db } = x;

  /**
   * A write to the index. An FTS5 table with `contentless_delete` can leave the connection's
   * last insert rowid at one of its own record ids, past 2^53: node:sqlite then refuses to
   * report it for this statement and for the next write that inserts nothing. The statement
   * reads it as a bigint, and a one-row temporary table puts the connection's last rowid back
   * to a small number.
   */
  const write = (sql: string, ...params: SqlValue[]): void => {
    const statement = db.prepare(sql) as ReturnType<typeof db.prepare> & {
      setReadBigInts?: (enabled: boolean) => void;
    };
    statement.setReadBigInts?.(true);
    statement.run(...params);
    // Made on every write: a write rolled back takes the temporary table with it.
    db.exec("CREATE TEMP TABLE IF NOT EXISTS asset_rowid_reset (x INTEGER)");
    db.prepare(
      "INSERT OR REPLACE INTO asset_rowid_reset (rowid, x) VALUES (1, 0)"
    ).run();
  };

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
      write("DELETE FROM asset_object_fts WHERE rowid = ?", rowid);
    if (row === undefined) return;
    rowid ??= (
      x.get<{ rowid: number }>(
        "INSERT INTO asset_search_row (object_id) VALUES (?) RETURNING rowid",
        objectId
      ) as { rowid: number }
    ).rowid;
    write(
      "INSERT INTO asset_object_fts (rowid, text) VALUES (?, ?)",
      rowid,
      row.search
    );
  };

  const exact = (query: string): ObjectId[] => {
    const keys = lookupKeys(query);
    if (keys.length === 0) return [];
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
      write("DELETE FROM asset_object_fts");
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
