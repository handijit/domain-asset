import { fillText } from "@handijitcom/app-kit";
import { canonicalJson, uniqueKey } from "@handijitcom/data";
import type { Row } from "@handijitcom/data";
import { sha256Hex } from "@handijitcom/data/sqlite";
import { customFieldScope } from "@handijitcom/domain-custom-field";
import type { CustomFieldDefinition } from "@handijitcom/domain-custom-field";

import {
  DEFAULT_MAX_DAILY_KM,
  LIMITS,
  METER_UNITS,
  OBJECT_ENTITY,
  TYPE_ENTITY,
} from "@handijitcom/domain-asset";
import type {
  AssetType,
  AssetTypeId,
  Identity,
  MeterUnit,
  RevisionField,
  TypeFieldInput,
  TypeInput,
  TypeRevision,
  TypeSchema,
  TypeSource,
} from "@handijitcom/domain-asset";

import { checkInteger, checkText, parseJson } from "./context";
import type { Internals, Issues } from "./context";

/** The part of the service over object types (`objectTypes`). */
type TypesPart = {
  /**
   * Installs a sector package's type (Oto Servis `arac`, Kurs `derslik`): adds it when no live
   * type has the code, and adds the custom fields it lacks (`@handijitcom/domain-custom-field`'s
   * `installFields`) and whether its code is `optional`, never overwriting what the user changed. Idempotent: run it at every
   * start. Answers the stored type.
   */
  readonly define: (code: string, schema: TypeSchema) => AssetType;
  /** Makes or changes a type the user edits; answers its id. */
  readonly save: (input: TypeInput) => AssetTypeId;
  readonly get: (id: AssetTypeId) => AssetType | null;
  readonly getByCode: (code: string) => AssetType | null;
  /** The live types, in their order. */
  readonly list: () => AssetType[];
  /** Soft-deletes a type no live object has. */
  readonly remove: (id: AssetTypeId, version: number) => void;
  /** The active custom fields a record of the type sees now (entity-wide and the type's own). */
  readonly fields: (id: AssetTypeId) => CustomFieldDefinition[];
  /**
   * Takes a new revision of the type's field schema when its fields changed since the last one
   * (after the user edited them in the custom field editor); answers the current revision.
   */
  readonly revise: (id: AssetTypeId) => number;
  /** The type's field schema revisions, the first one first. */
  readonly revisions: (id: AssetTypeId) => TypeRevision[];
};

/** The field scope of a type's own fields: `asset.type:<id>`. */
const typeScope = (id: string): string => customFieldScope(TYPE_ENTITY, id);

const isMeterUnit = (value: unknown): value is MeterUnit =>
  (METER_UNITS as readonly unknown[]).includes(value);

/** A stored identity read back; anything damaged reads as the defaults. */
const readIdentity = (text: unknown, defaultLabel: string): Identity => {
  const value = parseJson(text) as
    | {
        code?: { label?: unknown; compact?: unknown; optional?: unknown };
        second?: unknown;
      }
    | undefined;
  const code = value?.code;
  const second = value?.second as
    | {
        label?: unknown;
        compact?: unknown;
        required?: unknown;
        unique?: unknown;
      }
    | null
    | undefined;
  return {
    code: {
      label: typeof code?.label === "string" ? code.label : defaultLabel,
      compact: code?.compact === true,
      ...(typeof code?.optional === "boolean"
        ? { optional: code.optional }
        : {}),
    },
    second:
      typeof second?.label === "string"
        ? {
            label: second.label,
            compact: second.compact === true,
            required: second.required === true,
            unique: second.unique === true,
          }
        : null,
  };
};

const toType = (row: Row, defaultLabel: string): AssetType => ({
  id: row.id as AssetTypeId,
  version: row.version as number,
  code: row.code as string,
  name: row.name as string,
  identity: readIdentity(row.identity, defaultLabel),
  meterUnit: isMeterUnit(row.meter_unit) ? row.meter_unit : null,
  maxDailyIncrease: row.max_daily_increase as number | null,
  averageFactor: row.average_factor as number | null,
  fieldRevision: row.field_revision as number,
  source: row.source as TypeSource,
  sort: row.sort as number,
});

/** What a revision keeps of a field. */
const revisionField = (field: CustomFieldDefinition): RevisionField => ({
  key: field.key,
  label: field.label,
  type: field.type,
  hint: field.hint,
  required: field.required,
  config: field.config,
  scope: field.scope,
});

const createTypes = (x: Internals): TypesPart => {
  const { texts } = x;
  const words = texts.types;
  const store = x.stores.type;

  const rowOf = (id: string): Row | undefined => store.get(id);
  const get = (id: AssetTypeId): AssetType | null => {
    const row = rowOf(id);
    return row === undefined ? null : toType(row, words.defaultCodeLabel);
  };
  const rowByCode = (code: string): Row | undefined =>
    store.list({ where: "code_key = ?", params: [uniqueKey(code)] })[0];
  const getByCode = (code: string): AssetType | null => {
    const row = rowByCode(code);
    return row === undefined ? null : toType(row, words.defaultCodeLabel);
  };
  const list = (): AssetType[] =>
    store
      .list({ orderBy: "sort, code_key, id" })
      .map((row) => toType(row, words.defaultCodeLabel));

  const fields = (id: AssetTypeId): CustomFieldDefinition[] =>
    x.fields
      .list({ entity: OBJECT_ENTITY, scope: typeScope(id) })
      .filter((field) => field.archivedAt === null);

  const revisions = (id: AssetTypeId): TypeRevision[] =>
    x.stores.typeRevision
      .list({ where: "type_id = ?", params: [id], orderBy: "revision" })
      .map((row) => ({
        id: row.id as TypeRevision["id"],
        typeId: row.type_id as AssetTypeId,
        revision: row.revision as number,
        fields: parseJson(row.fields) as RevisionField[],
        digest: row.digest as string,
        createdAt: row.created_at as string,
      }));

  /** A new revision when the fields differ from the last one; answers whether it took one. */
  const reviseRow = (row: Row): { revision: number; revised: boolean } => {
    const id = row.id as AssetTypeId;
    const snapshot = fields(id).map(revisionField);
    const text = canonicalJson(snapshot);
    const digest = sha256Hex(text);
    const last = x.get<{ digest: string; revision: number }>(
      "SELECT digest, revision FROM asset_type_revision WHERE type_id = ? ORDER BY revision DESC LIMIT 1",
      id
    );
    if (last?.digest === digest)
      return { revision: last.revision, revised: false };
    const revision = (last?.revision ?? 0) + 1;
    x.stores.typeRevision.insert({
      type_id: id,
      revision,
      fields: text,
      digest,
    });
    store.update(id, row.version as number, { field_revision: revision });
    return { revision, revised: true };
  };

  const revise = (id: AssetTypeId): number =>
    x.data.transaction(() => {
      const row = rowOf(id) ?? x.fail("types.notFound");
      const { revision, revised } = reviseRow(row);
      if (revised)
        x.emit({ type: "asset.type.saved", typeId: id, isNew: false, revised });
      return revision;
    });

  /** Installs fields into the type's scope; a field the custom field store refuses is an error. */
  const install = (id: string, inputs: readonly TypeFieldInput[]): void => {
    if (inputs.length === 0) return;
    const result = x.fields.installFields(
      inputs.map((input) => ({
        ...input,
        entity: OBJECT_ENTITY,
        scope: typeScope(id),
      }))
    );
    if (result.refused.length > 0)
      x.fail("types.fieldsRefused", {
        values: {
          keys: result.refused.map((item) => item.key).join(", "),
        },
        field: "fields",
      });
  };

  /** The columns of a type from a schema, checked; `previous` fills what the schema leaves out. */
  const columnsOf = (
    issues: Issues,
    schema: TypeSchema,
    previous: AssetType | null
  ): Record<string, unknown> => {
    const name = checkText(issues, "name", schema.name, {
      max: LIMITS.name,
      empty: words.nameRequired,
      long: words.nameRequired,
    });
    const label = (
      field: string,
      value: string | undefined,
      fallback: string
    ): string => {
      const text = (value ?? fallback).trim();
      if (text === "") issues.push({ field, message: words.labelRequired });
      else if (text.length > LIMITS.label)
        issues.push({
          field,
          message: fillText(words.labelTooLong, { max: LIMITS.label }),
        });
      return text;
    };
    const identityInput = schema.identity;
    const codeInput = identityInput?.code;
    const secondInput =
      identityInput === undefined || !("second" in identityInput)
        ? previous === null
          ? null
          : previous.identity.second
        : (identityInput.second ?? null);
    const optional = codeInput?.optional ?? previous?.identity.code.optional;
    const identity: Identity = {
      code: {
        label: label(
          "identity.code.label",
          codeInput?.label,
          previous?.identity.code.label ?? words.defaultCodeLabel
        ),
        compact: codeInput?.compact ?? previous?.identity.code.compact ?? false,
        ...(optional === undefined ? {} : { optional }),
      },
      second:
        secondInput === null
          ? null
          : {
              label: label("identity.second.label", secondInput.label, ""),
              compact: secondInput.compact ?? false,
              required: secondInput.required ?? false,
              unique: secondInput.unique ?? false,
            },
    };
    const meterUnit =
      schema.meterUnit === undefined
        ? (previous?.meterUnit ?? null)
        : schema.meterUnit;
    if (meterUnit !== null && !isMeterUnit(meterUnit))
      issues.push({ field: "meterUnit", message: words.meterUnitInvalid });
    const maxDaily = checkInteger(
      x,
      issues,
      "maxDailyIncrease",
      schema.maxDailyIncrease === undefined
        ? previous === null
          ? meterUnit === "km"
            ? DEFAULT_MAX_DAILY_KM
            : null
          : previous.maxDailyIncrease
        : schema.maxDailyIncrease,
      {
        min: 1,
        max: LIMITS.maxDailyIncrease,
        label: words.maxDailyIncrease,
        nullable: true,
      }
    );
    const factor = checkInteger(
      x,
      issues,
      "averageFactor",
      schema.averageFactor === undefined
        ? (previous?.averageFactor ?? null)
        : schema.averageFactor,
      {
        min: 1,
        max: LIMITS.averageFactor,
        label: words.averageFactor,
        nullable: true,
      }
    );
    return {
      name,
      identity: JSON.stringify(identity),
      meter_unit: meterUnit,
      max_daily_increase: maxDaily,
      average_factor: factor,
      sort: schema.sort ?? previous?.sort ?? 0,
    };
  };

  const checkCode = (
    issues: Issues,
    code: string,
    exceptId: string | null
  ): string => {
    const text = checkText(issues, "code", code, {
      max: LIMITS.code,
      empty: words.codeRequired,
      long: words.codeTooLong,
    });
    if (text !== "") {
      const taken = rowByCode(text);
      if (taken !== undefined && taken.id !== exceptId)
        issues.push({ field: "code", message: words.codeTaken });
    }
    return text;
  };

  const define = (code: string, schema: TypeSchema): AssetType =>
    x.data.transaction(() => {
      const existing = rowByCode(code.trim());
      let row = existing;
      if (row === undefined) {
        const issues: Issues = [];
        const text = checkCode(issues, code, null);
        const columns = columnsOf(issues, schema, null);
        x.refuseAll(issues);
        row = store.insert({
          ...columns,
          code: text,
          code_key: uniqueKey(text),
          field_revision: 0,
          source: "package",
        });
      }
      // A type installed before its code could be left out takes the package's answer once; a
      // type that has an answer (the user's too) keeps it.
      const optional = schema.identity?.code?.optional;
      const { identity } = toType(row, words.defaultCodeLabel);
      const answered =
        optional !== undefined && identity.code.optional === undefined;
      if (answered)
        store.update(row.id as string, row.version as number, {
          identity: JSON.stringify({
            ...identity,
            code: { ...identity.code, optional },
          }),
        });
      install(row.id as string, schema.fields ?? []);
      const { revised } = reviseRow(rowOf(row.id as string) as Row);
      if (existing === undefined || answered || revised)
        x.emit({
          type: "asset.type.saved",
          typeId: row.id as AssetTypeId,
          isNew: existing === undefined,
          revised,
        });
      return get(row.id as AssetTypeId) as AssetType;
    });

  const save = (input: TypeInput): AssetTypeId =>
    x.data.transaction(() => {
      const row =
        input.id === null
          ? undefined
          : (rowOf(input.id) ?? x.fail("types.notFound"));
      const previous =
        row === undefined ? null : toType(row, words.defaultCodeLabel);
      const issues: Issues = [];
      const code = checkCode(issues, input.code, input.id);
      const columns = columnsOf(issues, input, previous);
      if (
        previous !== null &&
        columns.meter_unit !== previous.meterUnit &&
        x.get(
          `SELECT 1 AS found FROM asset_meter_reading r JOIN asset_object o ON o.id = r.object_id
           WHERE o.type_id = ? LIMIT 1`,
          previous.id
        ) !== undefined
      )
        issues.push({ field: "meterUnit", message: words.meterUnitInUse });
      x.refuseAll(issues);
      const values = { ...columns, code, code_key: uniqueKey(code) };
      const saved =
        row === undefined
          ? store.insert({ ...values, field_revision: 0, source: "user" })
          : store.update(row.id as string, x.versionOf(input.version), values);
      install(saved.id as string, input.fields ?? []);
      const { revised } = reviseRow(rowOf(saved.id as string) as Row);
      x.emit({
        type: "asset.type.saved",
        typeId: saved.id as AssetTypeId,
        isNew: row === undefined,
        revised,
      });
      return saved.id as AssetTypeId;
    });

  const remove = (id: AssetTypeId, version: number): void =>
    x.data.transaction(() => {
      if (rowOf(id) === undefined) x.fail("types.notFound");
      if (
        x.get(
          "SELECT 1 AS found FROM asset_object WHERE type_id = ? AND deleted_at IS NULL LIMIT 1",
          id
        ) !== undefined
      )
        x.fail("types.inUse");
      store.remove(id, version);
    });

  return {
    define,
    save,
    get,
    getByCode,
    list,
    remove,
    fields,
    revise,
    revisions,
  };
};

export { createTypes, toType, typeScope };
export type { TypesPart };
