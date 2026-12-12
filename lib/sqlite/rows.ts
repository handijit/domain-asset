import type { Row } from "@handijitcom/data";
import { parseCustomValues } from "@handijitcom/domain-custom-field";
import { ruleFromJson } from "@handijitcom/recurrence";
import type { CalendarRule } from "@handijitcom/recurrence";

import type {
  AssetObject,
  AssetTypeId,
  CompletionId,
  Countable,
  CountableId,
  MeterReading,
  MeterUnit,
  ObjectId,
  ObjectStatus,
  Occupancy,
  OccupancyId,
  OccupancyKind,
  Ownership,
  OwnershipId,
  OwnershipRole,
  PlanCompletion,
  PlanInterval,
  PlanPreset,
  PlanPresetId,
  PlanRegion,
  PlanRule,
  PlanRuleId,
  ReadingFlag,
  ReadingId,
  SecondRole,
  TypeSource,
} from "@handijitcom/domain-asset";

import { bool, parseJson, refOf } from "./context";

// Stored rows as the service answers them. Every mapper reads what the module wrote; a column a
// CHECK constraint holds is read as its type.

const toObject = (row: Row): AssetObject => ({
  id: row.id as ObjectId,
  version: row.version as number,
  typeId: row.type_id as AssetTypeId,
  parentId: row.parent_id as ObjectId | null,
  code: row.code as string,
  secondCode: row.second_code as string | null,
  name: row.name as string,
  status: row.status as ObjectStatus,
  branchId: row.branch_id as string | null,
  capacity: row.capacity as number | null,
  place: refOf(row.place_type, row.place_id),
  labelCode: row.label_code as string | null,
  note: row.note as string,
  inServiceOn: row.in_service_on as string | null,
  meterFactor: row.meter_factor as number | null,
  planRegion:
    row.plan_region === null
      ? null
      : (parseJson(row.plan_region) as PlanRegion),
  fieldRevision: row.field_revision as number,
  custom: parseCustomValues(row.custom_json as string),
  createdAt: row.created_at as string,
  updatedAt: row.updated_at as string,
});

const toOwnership = (row: Row): Ownership => {
  const second = refOf(row.second_type, row.second_id);
  return {
    id: row.id as OwnershipId,
    version: row.version as number,
    objectId: row.object_id as ObjectId,
    role: row.role as OwnershipRole,
    party: { type: row.party_type as string, id: row.party_id as string },
    partyName: row.party_name as string,
    second:
      second === null
        ? null
        : { ...second, role: row.second_role as SecondRole },
    secondName: row.second_name as string,
    fromDate: row.from_date as string,
    toDate: row.to_date as string | null,
    note: row.note as string,
  };
};

const toReading = (row: Row, day: string): MeterReading => {
  const flag = row.flag as ReadingFlag | null;
  const confirmed = row.confirmed_by !== null;
  const voided = row.voided_by !== null;
  return {
    id: row.id as ReadingId,
    objectId: row.object_id as ObjectId,
    at: row.read_at as string,
    day,
    value: row.value as number,
    unit: row.unit as MeterUnit,
    source: refOf(row.source_type, row.source_id),
    note: row.note as string,
    flag,
    confirmed,
    voided,
    trusted: !voided && (flag === null || confirmed),
    createdAt: row.created_at as string,
  };
};

/** A stored calendar rule (`calendarRule`'s, always with its interval) as the plan's interval. */
/** A plan's month or day interval from its two columns. */
const intervalOf = (unit: unknown, every: unknown): PlanInterval | null =>
  unit === null
    ? null
    : { unit: unit as PlanInterval["unit"], every: every as number };

/** A plan's own calendar rule from its JSON column. */
const ruleOf = (text: unknown): CalendarRule | null =>
  typeof text === "string" ? (ruleFromJson(text) as CalendarRule) : null;

const toPlanRule = (row: Row): PlanRule => ({
  id: row.id as PlanRuleId,
  version: row.version as number,
  objectId: row.object_id as ObjectId,
  presetId: row.preset_id as PlanPresetId | null,
  name: row.name as string,
  kind: row.kind as string,
  interval: intervalOf(row.interval_unit, row.interval_every),
  rule: ruleOf(row.calendar_rule),
  meterEvery: row.meter_every as number | null,
  startOn: row.start_on as string,
  startMeter: row.start_meter as number | null,
  reminderDays: row.reminder_days as number,
  active: bool(row.active),
  note: row.note as string,
});

const toPlanPreset = (row: Row): PlanPreset => ({
  id: row.id as PlanPresetId,
  version: row.version as number,
  typeId: row.type_id as AssetTypeId,
  code: row.code as string,
  name: row.name as string,
  kind: row.kind as string,
  interval: intervalOf(row.interval_unit, row.interval_every),
  meterEvery: row.meter_every as number | null,
  reminderDays: row.reminder_days as number,
  suggested: bool(row.suggested),
  asOf: row.as_of as string | null,
  source: row.source as TypeSource,
  sort: row.sort as number,
  note: row.note as string,
});

const toCompletion = (row: Row): PlanCompletion => ({
  id: row.id as CompletionId,
  ruleId: row.rule_id as PlanRuleId,
  objectId: row.object_id as ObjectId,
  doneOn: row.done_on as string,
  meter: row.meter as number | null,
  source: refOf(row.source_type, row.source_id),
  note: row.note as string,
  voided: row.voided_by !== null,
  createdAt: row.created_at as string,
});

const toCountable = (row: Row): Countable => ({
  id: row.id as CountableId,
  version: row.version as number,
  objectId: row.object_id as ObjectId | null,
  kind: row.kind as string,
  code: row.code as string,
  name: row.name as string,
  count: row.count as number,
  outOfService: row.out_of_service as number,
  capacityEach: row.capacity_each as number | null,
  branchId: row.branch_id as string | null,
  note: row.note as string,
});

const toOccupancy = (row: Row, now: string): Occupancy => {
  const expiresAt = row.expires_at as string | null;
  return {
    id: row.id as OccupancyId,
    version: row.version as number,
    objectId: row.object_id as ObjectId,
    kind: row.kind as OccupancyKind,
    occupant: {
      type: row.occupant_type as string,
      id: row.occupant_id as string,
    },
    occupantName: row.occupant_name as string,
    fromDate: row.from_date as string,
    toDate: row.to_date as string | null,
    expiresAt,
    expired: expiresAt !== null && expiresAt <= now,
    source: refOf(row.source_type, row.source_id),
    closedAt: row.closed_at as string | null,
    note: row.note as string,
  };
};

export {
  intervalOf,
  toCompletion,
  toCountable,
  toObject,
  toOccupancy,
  toOwnership,
  toPlanPreset,
  toPlanRule,
  toReading,
};
