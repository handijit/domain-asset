import type { CalendarRule } from "@handijitcom/recurrence";
import type {
  CustomFieldDefinition,
  CustomFieldValues,
} from "@handijitcom/domain-custom-field";

import type {
  METER_UNITS,
  OBJECT_STATUSES,
  OCCUPANCY_KINDS,
  OWNERSHIP_ROLES,
  PLAN_STATUSES,
  READING_FLAGS,
  SECOND_ROLES,
  TYPE_SOURCES,
} from "../shared/constants";
import type {
  AssetTypeId,
  CompletionId,
  CountableId,
  ObjectId,
  OccupancyId,
  OwnershipId,
  PlanPresetId,
  PlanRuleId,
  ReadingId,
  TypeRevisionId,
} from "./ids";

/** What a meter counts (`@handijitcom/recurrence`'s meter units): kilometres, hours, any counter. */
type MeterUnit = (typeof METER_UNITS)[number];
/** Whether an object is in use. */
type ObjectStatus = (typeof OBJECT_STATUSES)[number];
/** Who holds an object: its owner (malik) or its tenant (kiracı). */
type OwnershipRole = (typeof OWNERSHIP_ROLES)[number];
/** The second person of an ownership row: the user driver, or a contact person. */
type SecondRole = (typeof SECOND_ROLES)[number];
/** A stay (the object is filled) or a timed promise (held until it expires). */
type OccupancyKind = (typeof OCCUPANCY_KINDS)[number];
/** Where a plan stands on a day. */
type PlanStatus = (typeof PLAN_STATUSES)[number];
/** Why a reading was flagged when it was entered. */
type ReadingFlag = (typeof READING_FLAGS)[number];
/** Who made a type: the program's sector package (`define`) or the user (`save`). */
type TypeSource = (typeof TYPE_SOURCES)[number];
/** One identity field of a type: the plate, the serial number, the room number. */
type IdentityField = {
  /** What the form calls it ("Plaka", "Seri no", "Oda no"). */
  readonly label: string;
  /** Spaces removed and letters upper-cased when saved ("34 abc 123" → "34ABC123"). */
  readonly compact: boolean;
};
/** The code field of a type. */
type CodeIdentityField = IdentityField & {
  /** An object may have none: its `code` is then "". Absent in a type nobody asked it of. */
  readonly optional?: boolean;
};
/** The second identity field (the chassis number of a vehicle, the IMEI of a phone). */
type SecondIdentityField = IdentityField & {
  readonly required: boolean;
  /** No two live objects of the type hold the same value. */
  readonly unique: boolean;
};
/** A type's identity fields: `code` is always there; `second` only when the type has one. */
type Identity = {
  readonly code: CodeIdentityField;
  readonly second: SecondIdentityField | null;
};
/** An object type (`asset_type`). */
type AssetType = {
  readonly id: AssetTypeId;
  readonly version: number;
  readonly code: string;
  readonly name: string;
  readonly identity: Identity;
  /** What its objects' meters count; null for a type without a meter (a classroom). */
  readonly meterUnit: MeterUnit | null;
  /**
   * A reading more than this much per day above the previous one is suspicious (1.500 km for a
   * vehicle); null for no such limit.
   */
  readonly maxDailyIncrease: number | null;
  /**
   * A reading whose daily increase is more than this many times the object's daily usage (from
   * at least 14 days of readings) is suspicious; null for no such rule.
   */
  readonly averageFactor: number | null;
  /** The revision of the field schema its objects are saved with now (1 first). */
  readonly fieldRevision: number;
  readonly source: TypeSource;
  readonly sort: number;
};
/** What a revision keeps of each field: what gives its values their meaning. */
type RevisionField = Pick<
  CustomFieldDefinition,
  "key" | "label" | "type" | "hint" | "required" | "config" | "scope"
>;
/** One revision of a type's field schema: the fields its objects saw from then on. */
type TypeRevision = {
  readonly id: TypeRevisionId;
  readonly typeId: AssetTypeId;
  readonly revision: number;
  /** The active fields of the type at that revision, in their order. */
  readonly fields: readonly RevisionField[];
  /** The SHA-256 of the fields' canonical JSON. */
  readonly digest: string;
  readonly createdAt: string;
};
/** A polymorphic reference to another package's record (ORTAK §2). */
type Ref = {
  /** `<package short name>.<entity>`: `party.account`, `workorder.work_order`. */
  readonly type: string;
  readonly id: string;
};
/**
 * A corner of a region on a floor plan image: `[x, y]`, each from 0 to `PLAN_SCALE` (10 000,
 * the image's full width or height), counted from the top left corner.
 */
type PlanPoint = readonly [x: number, y: number];
/**
 * Where an object stands on its parent's floor plan image (a room on a floor, a shop on a mall
 * plan): a polygon of 3 to 64 corners. The image itself is the program's attachment.
 */
type PlanRegion = {
  readonly points: readonly PlanPoint[];
};
/** An object as stored (`asset_object`). */
type AssetObject = {
  readonly id: ObjectId;
  readonly version: number;
  readonly typeId: AssetTypeId;
  readonly parentId: ObjectId | null;
  readonly code: string;
  readonly secondCode: string | null;
  readonly name: string;
  readonly status: ObjectStatus;
  /** The branch the object belongs to (an `access` scope value); null for every branch. */
  readonly branchId: string | null;
  /** How many it holds (people, beds); null when it does not hold anyone. */
  readonly capacity: number | null;
  /** Where it stands (a customer location, `party.location`); null when not given. */
  readonly place: Ref | null;
  readonly labelCode: string | null;
  readonly note: string;
  /** The day it went into service (kurulum, montaj); its age counts from it. Null: not given. */
  readonly inServiceOn: string | null;
  /**
   * What its meter's readings are multiplied by (`Qty4`: 10 000 is one; an electricity meter's
   * current transformer, a heat cost allocator's radiator factor); null for one.
   */
  readonly meterFactor: number | null;
  /** Where it stands on its parent's floor plan; null when not placed. */
  readonly planRegion: PlanRegion | null;
  /** The field schema revision its custom values were last saved with. */
  readonly fieldRevision: number;
  readonly custom: CustomFieldValues;
  readonly createdAt: string;
  readonly updatedAt: string;
};
/** A row of an object list: the object, its type's code and name, and its parent's name. */
type ObjectListRow = AssetObject & {
  readonly typeCode: string;
  readonly typeName: string;
  readonly parentName: string | null;
};
/** A page of objects. */
type ObjectPage = {
  readonly rows: readonly ObjectListRow[];
  /** How many objects the filter holds in all. */
  readonly total: number;
};
/** An object with what is derived from it, never stored on its row. */
type ObjectDetail = ObjectListRow & {
  readonly type: AssetType;
  /** The objects above it, the top one first. */
  readonly path: readonly {
    readonly id: ObjectId;
    readonly name: string;
  }[];
  /** Who holds it today. */
  readonly owner: Ownership | null;
  readonly tenant: Ownership | null;
  /** The last reading that counts (not voided; not suspicious, or confirmed). */
  readonly lastReading: MeterReading | null;
  /** The fields a record of its type sees now. */
  readonly fields: readonly CustomFieldDefinition[];
};
/** A row of the ownership history (`asset_ownership`). */
type Ownership = {
  readonly id: OwnershipId;
  readonly version: number;
  readonly objectId: ObjectId;
  readonly role: OwnershipRole;
  readonly party: Ref;
  readonly partyName: string;
  /** The second person: the user driver of a company car, the contact of a flat. */
  readonly second:
    | (Ref & {
        readonly role: SecondRole;
      })
    | null;
  readonly secondName: string;
  /** The first day, `YYYY-MM-DD`. */
  readonly fromDate: string;
  /** The last day (included), or null while it lasts. */
  readonly toDate: string | null;
  readonly note: string;
};
/**
 * An object's age on a day and its work order count over the last months (`objects.age`; the
 * service engine's history and renewal candidates).
 */
type ObjectAge = {
  readonly objectId: ObjectId;
  /** The day it is for. */
  readonly on: string;
  readonly inServiceOn: string | null;
  /** Full years in service; null without `inServiceOn`. */
  readonly years: number | null;
  /** Full months in service; null without `inServiceOn`. */
  readonly months: number | null;
  /** Days in service; null without `inServiceOn`. */
  readonly days: number | null;
  /**
   * Its work orders from `from` to `to` (both included), as the program's work order count port
   * answers them; `count` is null when the program gave no such port.
   */
  readonly workOrders: {
    readonly from: string;
    readonly to: string;
    readonly count: number | null;
  };
};
/** A row of the meter reading ledger (`asset_meter_reading`). */
type MeterReading = {
  readonly id: ReadingId;
  readonly objectId: ObjectId;
  /** When the meter showed the value (ISO 8601 UTC). */
  readonly at: string;
  /** The company's day of `at`. */
  readonly day: string;
  readonly value: number;
  readonly unit: MeterUnit;
  readonly source: Ref | null;
  readonly note: string;
  /** Why it was flagged when entered; null for a reading that looked right. */
  readonly flag: ReadingFlag | null;
  /** Whether the user confirmed a flagged reading. */
  readonly confirmed: boolean;
  /** Whether it was voided (it counts for nothing). */
  readonly voided: boolean;
  /** Whether it counts for the last meter, the forecast and the next flag checks. */
  readonly trusted: boolean;
  readonly createdAt: string;
};
/** A calendar interval of a plan: every N months or every N days. */
type PlanInterval = {
  readonly unit: "month" | "day";
  readonly every: number;
};
/** A periodic plan rule (`asset_plan_rule`) with its derived state. */
type PlanRule = {
  readonly id: PlanRuleId;
  readonly version: number;
  readonly objectId: ObjectId;
  /** The preset of its type it was made from (`plans.applyPresets`); null for one made by hand. */
  readonly presetId: PlanPresetId | null;
  readonly name: string;
  /** The program's own kind of work ("periyodik_bakim", "muayene"). */
  readonly kind: string;
  /** Every N months or days; null with `rule` or for a meter-only plan. */
  readonly interval: PlanInterval | null;
  /**
   * The plan's own `@handijitcom/recurrence` calendar rule (weekly on a weekday, yearly on a
   * day) instead of `interval`; null with `interval` or for a meter-only plan.
   */
  readonly rule: CalendarRule | null;
  /** Every how much on the meter; null for a calendar-only plan. */
  readonly meterEvery: number | null;
  /** The day the plan counts from until the first completion (a rule's `start`). */
  readonly startOn: string;
  /** The reading the meter steps count from until the first completion. */
  readonly startMeter: number | null;
  /** How many days before the due day the plan shows on the reminder list. */
  readonly reminderDays: number;
  readonly active: boolean;
  readonly note: string;
};
/**
 * A plan preset of an object type (`asset_plan_preset`): a rule its objects get (control,
 * refill, test; the sector's `planDefaults`), applied with `plans.applyPresets`.
 */
type PlanPreset = {
  readonly id: PlanPresetId;
  readonly version: number;
  readonly typeId: AssetTypeId;
  /** Unique within the type; what a sector package installs it by. */
  readonly code: string;
  readonly name: string;
  readonly kind: string;
  readonly interval: PlanInterval | null;
  readonly meterEvery: number | null;
  readonly reminderDays: number;
  /** Shown as a suggestion ("öneri"), not as a rule of law. */
  readonly suggested: boolean;
  /** The day its values were taken from their source (a dated table); null when not given. */
  readonly asOf: string | null;
  readonly source: TypeSource;
  readonly sort: number;
  readonly note: string;
};
/** What a plan's state is derived from and what it says (`asset_plan_state`). */
type PlanState = {
  readonly ruleId: PlanRuleId;
  readonly objectId: ObjectId;
  readonly lastDoneOn: string | null;
  readonly lastDoneMeter: number | null;
  /** The next day by the calendar interval; null for a meter-only plan. */
  readonly nextOn: string | null;
  /** The next meter threshold; null for a calendar-only plan. */
  readonly nextMeter: number | null;
  /** The last trusted reading's value. */
  readonly currentMeter: number | null;
  /** The usage the forecast took: `usageDelta` over `usageDays` days. */
  readonly usageDelta: number | null;
  readonly usageDays: number | null;
  /** The day the meter is forecast to reach `nextMeter`; null without a forecast. */
  readonly forecastOn: string | null;
  /** The earlier of `nextOn` and `forecastOn` (whichever first). */
  readonly dueOn: string | null;
  /** `dueOn` less the rule's reminder days. */
  readonly remindOn: string | null;
  /** Whether the last trusted reading already reached `nextMeter`. */
  readonly meterDue: boolean;
};
/** A plan with its state and where it stands on a day. */
type PlanView = PlanRule & {
  readonly state: PlanState;
  readonly status: PlanStatus;
};
/** A row of the plan completion ledger (`asset_plan_completion`). */
type PlanCompletion = {
  readonly id: CompletionId;
  readonly ruleId: PlanRuleId;
  readonly objectId: ObjectId;
  readonly doneOn: string;
  readonly meter: number | null;
  readonly source: Ref | null;
  readonly note: string;
  readonly voided: boolean;
  readonly createdAt: string;
};
/** A countable resource (`asset_countable`). */
type Countable = {
  readonly id: CountableId;
  readonly version: number;
  /** The object it stands in (a gym hall, a pool); null when it belongs nowhere. */
  readonly objectId: ObjectId | null;
  /** The program's kind ("alet", "kulvar", "enstruman"). */
  readonly kind: string;
  readonly code: string;
  readonly name: string;
  /** How many there are. */
  readonly count: number;
  /** How many of them are out of service. */
  readonly outOfService: number;
  /** How many people one of them takes (six swimmers a lane); null for one. */
  readonly capacityEach: number | null;
  readonly branchId: string | null;
  readonly note: string;
};
/** How much of a countable resource can be used. */
type CountableAvailability = {
  readonly count: number;
  readonly outOfService: number;
  /** `count - outOfService`. */
  readonly available: number;
  /** `available × capacityEach` (`available` when one takes one). */
  readonly capacity: number;
};
/** An occupancy or a timed promise of an object (`asset_occupancy`). */
type Occupancy = {
  readonly id: OccupancyId;
  readonly version: number;
  readonly objectId: ObjectId;
  readonly kind: OccupancyKind;
  /** Who fills or is promised the object: an enrolment, a resident, a tenant's contract. */
  readonly occupant: Ref;
  readonly occupantName: string;
  readonly fromDate: string;
  readonly toDate: string | null;
  /** When a promise lapses (ISO 8601 UTC); null for a stay. */
  readonly expiresAt: string | null;
  /** Whether a promise has lapsed (derived from the file's clock). */
  readonly expired: boolean;
  /**
   * What it was given for (the waiting list application a bed was promised to); kept when the
   * promise becomes a stay. Null when not given.
   */
  readonly source: Ref | null;
  /** When a lapsed promise was released (`occupancy.releaseExpired`); null before. */
  readonly closedAt: string | null;
  readonly note: string;
};
/** A lapsed promise `occupancy.releaseExpired` closed, with its object's type. */
type ReleasedPromise = Occupancy & {
  readonly typeId: AssetTypeId;
};
/** How full an object is on a day. */
type OccupancyStatus = {
  readonly capacity: number;
  readonly occupied: number;
  readonly promised: number;
  /** `capacity - occupied - promised`, never below 0. */
  readonly free: number;
};
/** How full one of several objects is on a day (`occupancy.statuses`, an occupancy grid). */
type ObjectOccupancy = OccupancyStatus & {
  readonly objectId: ObjectId;
  /** The earliest last day of the rows that count that day (a stay ending soon); null for none. */
  readonly endsOn: string | null;
};
/** An object's meter use over a period (`meters.consumption`). */
type MeterConsumption = {
  readonly objectId: ObjectId;
  readonly from: string;
  readonly to: string;
  /**
   * The opening reading: the last trusted one before `from` (the closing reading of the period
   * before), else the first trusted one of the period; null without one.
   */
  readonly first: MeterReading | null;
  /** The closing reading: the last trusted one on or before `to`, after `first`; null without. */
  readonly last: MeterReading | null;
  /** `last - first` in the meter's unit; null without both readings. */
  readonly delta: number | null;
  /** The object's meter factor (`Qty4`), 10 000 when it has none. */
  readonly factor: number;
  /** `delta × factor`: the use in `Qty4` of the meter's unit; null without both readings. */
  readonly consumption: number | null;
};

export type {
  AssetObject,
  AssetType,
  Countable,
  CountableAvailability,
  CodeIdentityField,
  Identity,
  IdentityField,
  MeterConsumption,
  MeterReading,
  MeterUnit,
  ObjectAge,
  ObjectDetail,
  ObjectListRow,
  ObjectOccupancy,
  ObjectPage,
  ObjectStatus,
  Occupancy,
  OccupancyKind,
  OccupancyStatus,
  Ownership,
  OwnershipRole,
  PlanCompletion,
  PlanInterval,
  PlanPoint,
  PlanPreset,
  PlanRegion,
  PlanRule,
  PlanState,
  PlanStatus,
  PlanView,
  ReadingFlag,
  Ref,
  ReleasedPromise,
  RevisionField,
  SecondIdentityField,
  SecondRole,
  TypeRevision,
  TypeSource,
};
