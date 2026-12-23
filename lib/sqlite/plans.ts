import { uniqueKey } from "@handijitcom/data";
import type { Row } from "@handijitcom/data";
import type { SqlValue } from "@handijitcom/data/sqlite";
import { checkRule, parseRule, ruleToJson } from "@handijitcom/recurrence";
import type { CalendarRule } from "@handijitcom/recurrence";
import { addDays } from "@handijitcom/date";
import { sortKeyTr } from "@handijitcom/tr";

import {
  DEFAULT_REMINDER_DAYS,
  LIMITS,
  planStateOf,
  planStatusOf,
} from "@handijitcom/domain-asset";
import type {
  AssetType,
  AssetTypeId,
  CompletionId,
  CompletionInput,
  ObjectId,
  PlanCompletion,
  PlanInput,
  PlanInterval,
  PlanPreset,
  PlanPresetId,
  PlanPresetInput,
  PlanPresetSchema,
  PlanRuleId,
  PlanState,
  PlanStatus,
  PlanView,
} from "@handijitcom/domain-asset";

import { bool, checkDate, checkInteger, checkRef, checkText } from "./context";
import type { Internals, Issues } from "./context";
import { endOfDay, trustedReadings } from "./meters";
import { toCompletion, toPlanPreset, toPlanRule } from "./rows";

/** What `plans.due` filters by. */
type DueQuery = {
  /** The day the list is for; default today. */
  readonly on?: string;
  /** Also the plans whose reminder day comes within this many days after `on`. Default 0. */
  readonly withinDays?: number;
  readonly objectIds?: readonly ObjectId[];
  /** The branches a user may see; absent or null for every object. */
  readonly branchIds?: readonly string[] | null;
  /** The plans of these kinds of work (control, refill, test). */
  readonly kinds?: readonly string[];
};

/** The part of the service over periodic plans (`plans`). */
type PlansPart = {
  /** Saves a plan rule and rebuilds its state; answers its id. */
  readonly save: (input: PlanInput) => PlanRuleId;
  /** Soft-deletes a rule; its completions stay. */
  readonly remove: (id: PlanRuleId, version: number) => void;
  /** A rule with its state and where it stands on `today` (default the company's today). */
  readonly get: (
    id: PlanRuleId,
    options?: { readonly today?: string }
  ) => PlanView | null;
  /** An object's rules, by name. */
  readonly list: (
    objectId: ObjectId,
    options?: { readonly today?: string }
  ) => PlanView[];
  /**
   * Records that a plan's work was done (a work order closed); the next day and threshold count
   * from it. Completing from the same source again answers the completion it recorded.
   */
  readonly complete: (input: CompletionInput) => PlanCompletion;
  /** Voids a completion entered by mistake (a void row, never a change). */
  readonly voidCompletion: (id: CompletionId, reason: string) => PlanCompletion;
  /** A rule's completions, the latest first (voided ones too, marked). */
  readonly completions: (ruleId: PlanRuleId) => PlanCompletion[];
  /**
   * The reminder list: active plans of live objects whose reminder day has come (within
   * `withinDays`) or whose meter reached the threshold, the earliest due first.
   */
  readonly due: (query?: DueQuery) => PlanView[];
  /**
   * Rebuilds the derived plan states (after a sync) of the objects given,
   * or of every rule; answers how many rules it rebuilt.
   */
  readonly rebuild: (objectIds?: readonly ObjectId[]) => number;
  /**
   * Works out the states of the rules written past the service (an undo, a sync); answers how many.
   * Every read here does it first: call it before SQL of your own over `asset_plan_state`.
   */
  readonly settle: () => number;
  /**
   * Installs a plan preset of a type from a sector package (`planDefaults`), idempotently: a
   * preset of that code already there (perhaps changed by the user) stays as it is, and a
   * package preset of that code the user removed stays removed: the removed one is answered
   * (`getPreset` gives null for it) and `applyPresets` never gives its rule. `savePreset` may
   * still take the code on purpose.
   */
  readonly definePreset: (
    typeId: AssetTypeId,
    code: string,
    schema: PlanPresetSchema
  ) => PlanPreset;
  /** Saves a plan preset the user makes or changes; answers its id. */
  readonly savePreset: (input: PlanPresetInput) => PlanPresetId;
  readonly getPreset: (id: PlanPresetId) => PlanPreset | null;
  /** A type's live presets, by sort and code: its default rule set. */
  readonly presets: (typeId: AssetTypeId) => PlanPreset[];
  /** Soft-deletes a preset; the rules made from it stay. */
  readonly removePreset: (id: PlanPresetId, version: number) => void;
  /**
   * Gives an object the rules of its type's presets (all of them, or those `codes` name) it
   * has no live rule from yet, counted from `startOn` (default today) and `startMeter` (default
   * the last trusted reading); answers the new rules' ids in the presets' order. Applying
   * again adds nothing.
   */
  readonly applyPresets: (
    objectId: ObjectId,
    options?: {
      readonly codes?: readonly string[];
      readonly startOn?: string;
      readonly startMeter?: number | null;
    }
  ) => PlanRuleId[];
};

const STATE_SQL = `SELECT r.*, s.last_done_on, s.last_done_meter, s.next_on, s.next_meter,
  s.current_meter, s.usage_delta, s.usage_days, s.forecast_on, s.due_on, s.remind_on, s.meter_due
  FROM asset_plan_rule r JOIN asset_plan_state s ON s.rule_id = r.id`;

const toState = (row: Row): PlanState => ({
  ruleId: row.id as PlanRuleId,
  objectId: row.object_id as ObjectId,
  lastDoneOn: row.last_done_on as string | null,
  lastDoneMeter: row.last_done_meter as number | null,
  nextOn: row.next_on as string | null,
  nextMeter: row.next_meter as number | null,
  currentMeter: row.current_meter as number | null,
  usageDelta: row.usage_delta as number | null,
  usageDays: row.usage_days as number | null,
  forecastOn: row.forecast_on as string | null,
  dueOn: row.due_on as string | null,
  remindOn: row.remind_on as string | null,
  meterDue: bool(row.meter_due),
});

const createPlans = (x: Internals): PlansPart => {
  const { texts } = x;
  const words = texts.plans;
  const store = x.stores.planRule;
  const completionStore = x.stores.planCompletion;

  const view = (row: Row, today: string): PlanView => {
    const rule = toPlanRule(row);
    const state = toState(row);
    const status: PlanStatus = planStatusOf(state, rule.active, today);
    return { ...rule, state, status };
  };

  // The object's row and its type's are there even when soft-deleted (foreign keys).
  const meterUnitOf = (objectId: string): AssetType["meterUnit"] =>
    (
      x.get<{ meter_unit: AssetType["meterUnit"] }>(
        "SELECT t.meter_unit FROM asset_object o JOIN asset_type t ON t.id = o.type_id WHERE o.id = ?",
        objectId
      ) as { meter_unit: AssetType["meterUnit"] }
    ).meter_unit;

  const rebuildRule = (row: Row): void => {
    const objectId = row.object_id as string;
    const rule = toPlanRule(row);
    const done = x.get<{ done_on: string; meter: number | null }>(
      `SELECT done_on, meter FROM asset_plan_completion WHERE rule_id = ? AND kind = 'done'
         AND voided_by IS NULL ORDER BY done_on DESC, created_at DESC, id DESC LIMIT 1`,
      rule.id
    );
    const lastDone =
      done === undefined
        ? null
        : {
            on: done.done_on,
            meter:
              done.meter ??
              trustedReadings(x, objectId, 1, endOfDay(x, done.done_on))[0]
                ?.value ??
              null,
          };
    const state = planStateOf({
      interval: rule.interval,
      rule: rule.rule,
      meterEvery: rule.meterEvery,
      startOn: rule.startOn,
      startMeter: rule.startMeter,
      reminderDays: rule.reminderDays,
      meterUnit: meterUnitOf(objectId),
      lastDone,
      readings: trustedReadings(x, objectId, 3),
    });
    x.db
      .prepare(
        `INSERT OR REPLACE INTO asset_plan_state (rule_id, object_id, last_done_on, last_done_meter,
           next_on, next_meter, current_meter, usage_delta, usage_days, forecast_on, due_on,
           remind_on, meter_due) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        rule.id,
        objectId,
        state.lastDoneOn,
        state.lastDoneMeter,
        state.nextOn,
        state.nextMeter,
        state.currentMeter,
        state.usageDelta,
        state.usageDays,
        state.forecastOn,
        state.dueOn,
        state.remindOn,
        state.meterDue ? 1 : 0
      );
  };

  const rebuild = (objectIds?: readonly ObjectId[]): number =>
    x.data.transaction(() => {
      const rows =
        objectIds === undefined
          ? store.list()
          : objectIds.length === 0
            ? []
            : store.list({
                where: `object_id IN (${objectIds.map(() => "?").join(", ")})`,
                params: objectIds,
              });
      if (objectIds === undefined) x.db.exec("DELETE FROM asset_plan_state");
      for (const row of rows) rebuildRule(row);
      return rows.length;
    });

  const settle = (): number => {
    const rows = store.list({
      where:
        "NOT EXISTS (SELECT 1 FROM asset_plan_state s WHERE s.rule_id = asset_plan_rule.id)",
    });
    if (rows.length > 0)
      x.data.transaction(() => {
        for (const row of rows) rebuildRule(row);
      });
    return rows.length;
  };

  /**
   * A plan's own calendar rule, checked by `@handijitcom/recurrence` (each issue on
   * `rule.<path>` with the package's sentence) and written alike (`parseRule`); a meter rule is
   * no calendar. Null with an issue.
   */
  const checkCalendar = (
    issues: Issues,
    value: unknown
  ): CalendarRule | null => {
    const found = checkRule(value);
    for (const issue of found)
      issues.push({
        field: issue.path === "" ? "rule" : `rule.${issue.path}`,
        message: issue.message,
      });
    if (found.length > 0) return null;
    const rule = parseRule(value);
    if ("frequency" in rule) return rule;
    issues.push({ field: "rule", message: words.ruleNotCalendar });
    return null;
  };

  const require = (id: string): Row =>
    store.get(id) ?? x.fail("plans.notFound");

  const saveRule = (
    input: PlanInput,
    presetId: PlanPresetId | null
  ): PlanRuleId =>
    x.data.transaction(() => {
      const row = input.id === null ? undefined : require(input.id);
      const previous = row === undefined ? null : toPlanRule(row);
      if (x.stores.object.get(input.objectId) === undefined)
        x.fail("objects.notFound", { field: "objectId" });
      const issues: Issues = [];
      if (previous !== null && previous.objectId !== input.objectId)
        issues.push({ field: "objectId", message: words.objectFixed });
      const name = checkText(issues, "name", input.name, {
        max: LIMITS.name,
        empty: words.nameRequired,
        long: words.nameTooLong,
      });
      const kind = checkText(issues, "kind", input.kind ?? previous?.kind, {
        max: LIMITS.kind,
        long: words.kindTooLong,
      });
      // A calendar given on its own replaces the stored one of the other kind.
      const ruleGiven = input.rule !== undefined && input.rule !== null;
      const intervalGiven =
        input.interval !== undefined && input.interval !== null;
      const intervalInput =
        input.interval === undefined
          ? ruleGiven
            ? null
            : (previous?.interval ?? null)
          : input.interval;
      const ruleInput =
        input.rule === undefined
          ? intervalGiven
            ? null
            : (previous?.rule ?? null)
          : input.rule;
      if (intervalInput !== null && ruleInput !== null)
        issues.push({ field: "rule", message: words.intervalOrRule });
      const rule = ruleInput === null ? null : checkCalendar(issues, ruleInput);
      let interval: PlanInterval | null = null;
      if (intervalInput !== null) {
        if (intervalInput.unit !== "month" && intervalInput.unit !== "day")
          issues.push({ field: "interval.unit", message: words.intervalUnit });
        const every = checkInteger(
          x,
          issues,
          "interval.every",
          intervalInput.every,
          {
            min: 1,
            max: LIMITS.interval,
            label: words.interval,
            nullable: false,
          }
        );
        if (every !== null) interval = { unit: intervalInput.unit, every };
      }
      const meterEvery = checkInteger(
        x,
        issues,
        "meterEvery",
        input.meterEvery === undefined
          ? (previous?.meterEvery ?? null)
          : input.meterEvery,
        {
          min: 1,
          max: LIMITS.meterEvery,
          label: words.meterEvery,
          nullable: true,
        }
      );
      if (meterEvery !== null && meterUnitOf(input.objectId) === null)
        issues.push({ field: "meterEvery", message: words.noMeter });
      if (intervalInput === null && ruleInput === null && meterEvery === null)
        issues.push({ field: "interval", message: words.needsInterval });
      if (
        rule !== null &&
        input.startOn !== undefined &&
        input.startOn !== rule.start
      )
        issues.push({ field: "startOn", message: words.startOnRule });
      const startOn = checkDate(
        x,
        issues,
        "startOn",
        rule?.start ?? input.startOn ?? previous?.startOn ?? x.today()
      ) as string;
      const startMeter =
        meterEvery === null
          ? null
          : checkInteger(
              x,
              issues,
              "startMeter",
              input.startMeter === undefined || input.startMeter === null
                ? (previous?.startMeter ??
                    trustedReadings(x, input.objectId, 1)[0]?.value ??
                    0)
                : input.startMeter,
              {
                min: 0,
                max: LIMITS.meter,
                label: words.startMeter,
                nullable: false,
              }
            );
      const reminderDays = checkInteger(
        x,
        issues,
        "reminderDays",
        input.reminderDays ?? previous?.reminderDays ?? DEFAULT_REMINDER_DAYS,
        {
          min: 0,
          max: LIMITS.reminderDays,
          label: words.reminderDays,
          nullable: false,
        }
      );
      const note = checkText(issues, "note", input.note ?? previous?.note, {
        max: LIMITS.note,
        long: texts.common.noteTooLong,
      });
      x.refuseAll(issues);
      const columns = {
        object_id: input.objectId,
        name,
        name_sort: sortKeyTr(name),
        kind,
        interval_unit: interval?.unit ?? null,
        interval_every: interval?.every ?? null,
        calendar_rule: rule === null ? null : ruleToJson(rule),
        meter_every: meterEvery,
        start_on: startOn,
        start_meter: startMeter,
        reminder_days: reminderDays,
        active: (input.active ?? previous?.active ?? true) ? 1 : 0,
        note,
      };
      const saved =
        row === undefined
          ? store.insert({ ...columns, preset_id: presetId })
          : store.update(row.id as string, x.versionOf(input.version), columns);
      rebuildRule(saved);
      return saved.id as PlanRuleId;
    });

  const save = (input: PlanInput): PlanRuleId => saveRule(input, null);

  const remove = (id: PlanRuleId, version: number): void =>
    x.data.transaction(() => {
      require(id);
      store.remove(id, version);
    });

  const views = (
    where: string,
    params: SqlValue[],
    today: string,
    tail = ""
  ): PlanView[] => {
    settle();
    return x
      .all<Row>(
        `${STATE_SQL} WHERE r.deleted_at IS NULL AND ${where} ${tail}`,
        ...params
      )
      .map((row) => view(row, today));
  };

  const get: PlansPart["get"] = (id, options = {}) =>
    views("r.id = ?", [id], options.today ?? x.today())[0] ?? null;

  const list: PlansPart["list"] = (objectId, options = {}) =>
    views(
      "r.object_id = ?",
      [objectId],
      options.today ?? x.today(),
      "ORDER BY r.name_sort, r.id"
    );

  const complete = (input: CompletionInput): PlanCompletion =>
    x.data.transaction(() => {
      const rule = require(input.ruleId);
      const issues: Issues = [];
      const doneOn = checkDate(x, issues, "doneOn", input.doneOn) as string;
      const meter = checkInteger(x, issues, "meter", input.meter, {
        min: 0,
        max: LIMITS.meter,
        label: words.meter,
        nullable: true,
      });
      const source = checkRef(x, issues, "source", input.source);
      const note = checkText(issues, "note", input.note, {
        max: LIMITS.note,
        long: texts.common.noteTooLong,
      });
      x.refuseAll(issues);
      if (source !== null) {
        const recorded = x.get<Row>(
          `SELECT * FROM asset_plan_completion WHERE rule_id = ? AND kind = 'done'
             AND source_type = ? AND source_id = ? AND voided_by IS NULL LIMIT 1`,
          input.ruleId,
          source.type,
          source.id
        );
        if (recorded !== undefined) return toCompletion(recorded);
      }
      const row = completionStore.insert({
        rule_id: input.ruleId,
        object_id: rule.object_id,
        kind: "done",
        done_on: doneOn,
        meter,
        source_type: source?.type ?? null,
        source_id: source?.id ?? null,
        target_id: null,
        note,
      });
      rebuildRule(rule);
      x.emit({
        type: "asset.plan.completed",
        ruleId: input.ruleId,
        completionId: row.id as CompletionId,
        objectId: rule.object_id as ObjectId,
      });
      return toCompletion(row);
    });

  const voidCompletion = (id: CompletionId, reason: string): PlanCompletion =>
    x.data.transaction(() => {
      const row = completionStore.get(id);
      if (row === undefined || row.kind !== "done")
        x.fail("plans.completionNotFound");
      if (row.voided_by !== null) x.fail("plans.alreadyVoided");
      const issues: Issues = [];
      const note = checkText(issues, "reason", reason, {
        max: LIMITS.note,
        empty: words.reasonRequired,
        long: texts.common.noteTooLong,
      });
      x.refuseAll(issues);
      const entry = completionStore.insert({
        rule_id: row.rule_id,
        object_id: row.object_id,
        kind: "void",
        done_on: row.done_on,
        meter: row.meter,
        source_type: null,
        source_id: null,
        target_id: row.id,
        note,
      });
      const linked = completionStore.link(id, "voided_by", entry.id as string);
      const rule = store.get(row.rule_id as string);
      if (rule !== undefined) rebuildRule(rule);
      return toCompletion(linked);
    });

  const completions = (ruleId: PlanRuleId): PlanCompletion[] =>
    completionStore
      .list({
        where: "rule_id = ? AND kind = 'done'",
        params: [ruleId],
        orderBy: "done_on DESC, created_at DESC, id DESC",
      })
      .map(toCompletion);

  const due = (query: DueQuery = {}): PlanView[] => {
    const today = query.on ?? x.today();
    const until = addDays(
      today,
      Math.max(0, Math.trunc(query.withinDays ?? 0))
    );
    const where = [
      "r.active = 1",
      "(s.meter_due = 1 OR s.remind_on <= ?)",
      "EXISTS (SELECT 1 FROM asset_object o WHERE o.id = r.object_id AND o.deleted_at IS NULL",
    ];
    const params: SqlValue[] = [until];
    const branchIds = query.branchIds ?? null;
    let objectClause = "";
    if (branchIds !== null) {
      objectClause = ` AND (o.branch_id IS NULL${branchIds.map(() => " OR o.branch_id = ?").join("")})`;
      params.push(...branchIds);
    }
    where[2] = `${where[2] as string}${objectClause})`;
    if (query.kinds !== undefined) {
      where.push(
        query.kinds.length === 0
          ? "0"
          : `r.kind IN (${query.kinds.map(() => "?").join(", ")})`
      );
      params.push(...query.kinds);
    }
    if (query.objectIds !== undefined) {
      where.push(
        query.objectIds.length === 0
          ? "0"
          : `r.object_id IN (${query.objectIds.map(() => "?").join(", ")})`
      );
      params.push(...query.objectIds);
    }
    return views(
      where.join(" AND "),
      params,
      today,
      "ORDER BY s.due_on IS NULL, s.due_on, r.id"
    );
  };

  const presetStore = x.stores.planPreset;

  const requirePreset = (id: string): Row =>
    presetStore.get(id) ?? x.fail("plans.presetNotFound");

  const presetByCode = (typeId: string, code: string): Row | undefined =>
    presetStore.list({
      where: "type_id = ? AND code_key = ?",
      params: [typeId, uniqueKey(code)],
    })[0];

  /** The last package preset of a code the user removed: a sector start must not bring it back. */
  const removedPackagePreset = (
    typeId: string,
    code: string
  ): Row | undefined =>
    x.all<Row>(
      `SELECT * FROM asset_plan_preset WHERE type_id = ? AND code_key = ?
         AND source = 'package' AND deleted_at IS NOT NULL
       ORDER BY deleted_at DESC, id DESC LIMIT 1`,
      typeId,
      uniqueKey(code.trim())
    )[0];

  /** A preset's columns from a schema, checked; `previous` fills what the schema leaves out. */
  const presetColumns = (
    issues: Issues,
    typeId: string,
    schema: PlanPresetSchema,
    previous: PlanPreset | null
  ): Record<string, unknown> => {
    const name = checkText(issues, "name", schema.name, {
      max: LIMITS.name,
      empty: words.nameRequired,
      long: words.nameTooLong,
    });
    const kind = checkText(issues, "kind", schema.kind ?? previous?.kind, {
      max: LIMITS.kind,
      long: words.kindTooLong,
    });
    const intervalInput =
      schema.interval === undefined
        ? (previous?.interval ?? null)
        : schema.interval;
    let interval: PlanInterval | null = null;
    if (intervalInput !== null) {
      if (intervalInput.unit !== "month" && intervalInput.unit !== "day")
        issues.push({ field: "interval.unit", message: words.intervalUnit });
      const every = checkInteger(
        x,
        issues,
        "interval.every",
        intervalInput.every,
        { min: 1, max: LIMITS.interval, label: words.interval, nullable: false }
      );
      if (every !== null) interval = { unit: intervalInput.unit, every };
    }
    const meterEvery = checkInteger(
      x,
      issues,
      "meterEvery",
      schema.meterEvery === undefined
        ? (previous?.meterEvery ?? null)
        : schema.meterEvery,
      {
        min: 1,
        max: LIMITS.meterEvery,
        label: words.meterEvery,
        nullable: true,
      }
    );
    if (
      meterEvery !== null &&
      (
        x.get<{ meter_unit: string | null }>(
          "SELECT meter_unit FROM asset_type WHERE id = ?",
          typeId
        ) as { meter_unit: string | null }
      ).meter_unit === null
    )
      issues.push({ field: "meterEvery", message: words.presetNoMeter });
    if (intervalInput === null && meterEvery === null)
      issues.push({ field: "interval", message: words.needsInterval });
    const reminderDays = checkInteger(
      x,
      issues,
      "reminderDays",
      schema.reminderDays ?? previous?.reminderDays ?? DEFAULT_REMINDER_DAYS,
      {
        min: 0,
        max: LIMITS.reminderDays,
        label: words.reminderDays,
        nullable: false,
      }
    );
    const asOf = checkDate(
      x,
      issues,
      "asOf",
      schema.asOf === undefined ? (previous?.asOf ?? null) : schema.asOf,
      true
    );
    const note = checkText(issues, "note", schema.note ?? previous?.note, {
      max: LIMITS.note,
      long: texts.common.noteTooLong,
    });
    return {
      name,
      kind,
      interval_unit: interval?.unit ?? null,
      interval_every: interval?.every ?? null,
      meter_every: meterEvery,
      reminder_days: reminderDays,
      suggested: (schema.suggested ?? previous?.suggested ?? true) ? 1 : 0,
      as_of: asOf,
      sort: schema.sort ?? previous?.sort ?? 0,
      note,
    };
  };

  /** A preset's code, checked: required, short enough, unique within its type. */
  const presetCode = (
    issues: Issues,
    typeId: string,
    code: string,
    exceptId: string | null
  ): string => {
    const text = checkText(issues, "code", code, {
      max: LIMITS.code,
      empty: words.presetCodeRequired,
      long: words.presetCodeTooLong,
    });
    if (text !== "") {
      const taken = presetByCode(typeId, text);
      if (taken !== undefined && taken.id !== exceptId)
        issues.push({ field: "code", message: words.presetCodeTaken });
    }
    return text;
  };

  const requireType = (typeId: string): void => {
    if (x.stores.type.get(typeId) === undefined)
      x.fail("types.notFound", { field: "typeId" });
  };

  const definePreset: PlansPart["definePreset"] = (typeId, code, schema) =>
    x.data.transaction(() => {
      requireType(typeId);
      const existing =
        presetByCode(typeId, code.trim()) ?? removedPackagePreset(typeId, code);
      if (existing !== undefined) return toPlanPreset(existing);
      const issues: Issues = [];
      const text = presetCode(issues, typeId, code, null);
      const columns = presetColumns(issues, typeId, schema, null);
      x.refuseAll(issues);
      return toPlanPreset(
        presetStore.insert({
          ...columns,
          type_id: typeId,
          code: text,
          code_key: uniqueKey(text),
          source: "package",
        })
      );
    });

  const savePreset = (input: PlanPresetInput): PlanPresetId =>
    x.data.transaction(() => {
      const row = input.id === null ? undefined : requirePreset(input.id);
      const previous = row === undefined ? null : toPlanPreset(row);
      requireType(input.typeId);
      const issues: Issues = [];
      if (previous !== null && previous.typeId !== input.typeId)
        issues.push({ field: "typeId", message: words.presetTypeFixed });
      const code = presetCode(
        issues,
        input.typeId,
        input.code,
        previous?.id ?? null
      );
      const columns = presetColumns(issues, input.typeId, input, previous);
      x.refuseAll(issues);
      const values = { ...columns, code, code_key: uniqueKey(code) };
      const saved =
        row === undefined
          ? presetStore.insert({
              ...values,
              type_id: input.typeId,
              source: "user",
            })
          : presetStore.update(
              row.id as string,
              x.versionOf(input.version),
              values
            );
      return saved.id as PlanPresetId;
    });

  const getPreset = (id: PlanPresetId): PlanPreset | null => {
    const row = presetStore.get(id);
    return row === undefined ? null : toPlanPreset(row);
  };

  const presets = (typeId: AssetTypeId): PlanPreset[] =>
    presetStore
      .list({
        where: "type_id = ?",
        params: [typeId],
        orderBy: "sort, code_key, id",
      })
      .map(toPlanPreset);

  const removePreset = (id: PlanPresetId, version: number): void =>
    x.data.transaction(() => {
      requirePreset(id);
      presetStore.remove(id, version);
    });

  const applyPresets: PlansPart["applyPresets"] = (objectId, options = {}) =>
    x.data.transaction(() => {
      const object =
        x.stores.object.get(objectId) ??
        x.fail("objects.notFound", { field: "objectId" });
      const all = presets(object.type_id as AssetTypeId);
      let chosen = all;
      if (options.codes !== undefined) {
        const keys = options.codes.map((code) => uniqueKey(code.trim()));
        const known = new Set(all.map((preset) => uniqueKey(preset.code)));
        if (keys.some((key) => !known.has(key)))
          x.fail("plans.presetNotFound", { field: "codes" });
        chosen = all.filter((preset) => keys.includes(uniqueKey(preset.code)));
      }
      const created: PlanRuleId[] = [];
      for (const preset of chosen) {
        const made = x.get(
          `SELECT 1 AS found FROM asset_plan_rule WHERE object_id = ? AND preset_id = ?
             AND deleted_at IS NULL LIMIT 1`,
          objectId,
          preset.id
        );
        if (made !== undefined) continue;
        created.push(
          saveRule(
            {
              id: null,
              objectId,
              name: preset.name,
              kind: preset.kind,
              interval: preset.interval,
              meterEvery: preset.meterEvery,
              ...(options.startOn === undefined
                ? {}
                : { startOn: options.startOn }),
              ...(options.startMeter === undefined
                ? {}
                : { startMeter: options.startMeter }),
              reminderDays: preset.reminderDays,
              note: preset.note,
            },
            preset.id
          )
        );
      }
      return created;
    });

  return {
    save,
    remove,
    get,
    list,
    complete,
    voidCompletion,
    completions,
    due,
    rebuild,
    settle,
    definePreset,
    savePreset,
    getPreset,
    presets,
    removePreset,
    applyPresets,
  };
};

export { createPlans };
export type { DueQuery, PlansPart };
