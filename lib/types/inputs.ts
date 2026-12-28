import type { CalendarRule } from "@handijitcom/recurrence";
import type {
  CustomFieldInput,
  CustomFieldValues,
} from "@handijitcom/domain-custom-field";

import type {
  AssetTypeId,
  CompletionId,
  CountableId,
  ObjectId,
  OccupancyId,
  OwnershipId,
  PlanPresetId,
  PlanRuleId,
} from "./ids";
import type {
  MeterReading,
  PlanInterval,
  PlanRegion,
  ObjectStatus,
  MeterUnit,
  OwnershipRole,
  SecondRole,
  Ref,
  ReleasedPromise,
} from "./model";

/** Says no to the write an event announces, with the sentence the user reads. */
type Refuse = (message: string) => void;
/**
 * What the module tells the program inside each write's transaction (ORTAK §10: an
 * engine follows the registry through `@handijitcom/engine-kit`'s event hooks). `…removing` comes
 * before the write and carries `refuse` (a work order package refuses an object with open work
 * orders); a hook that throws undoes the whole write. The others come after it.
 */
type AssetEvent =
  | {
      readonly type: "asset.type.saved";
      readonly typeId: AssetTypeId;
      readonly isNew: boolean;
      /** Whether the type's field schema got a new revision. */
      readonly revised: boolean;
    }
  | {
      readonly type: "asset.object.saved";
      readonly objectId: ObjectId;
      readonly isNew: boolean;
    }
  | {
      readonly type: "asset.object.removing";
      readonly objectId: ObjectId;
      readonly refuse: Refuse;
    }
  | {
      readonly type: "asset.object.removed";
      readonly objectId: ObjectId;
    }
  | {
      readonly type: "asset.ownership.saved";
      readonly ownershipId: OwnershipId;
      readonly objectId: ObjectId;
    }
  | {
      readonly type: "asset.meter.posted";
      readonly reading: MeterReading;
    }
  | {
      readonly type: "asset.meter.voided";
      readonly reading: MeterReading;
    }
  | {
      readonly type: "asset.plan.completed";
      readonly ruleId: PlanRuleId;
      readonly completionId: CompletionId;
      readonly objectId: ObjectId;
    }
  | {
      readonly type: "asset.occupancy.saved";
      readonly occupancyId: OccupancyId;
      readonly objectId: ObjectId;
    }
  | {
      /** A lapsed promise was released (`units.hold.expire`): the object is free again. */
      readonly type: "asset.occupancy.released";
      readonly promise: ReleasedPromise;
    };
/** The kinds of event. */
type AssetEventType = AssetEvent["type"];

/** One identity field as a type gives it; `compact` defaults to false. */
type IdentityFieldInput = {
  readonly label: string;
  readonly compact?: boolean;
};
/** The code field as a type gives it. */
type CodeIdentityFieldInput = IdentityFieldInput & {
  /**
   * An object may have no code (a device whose serial number cannot be read): saved blank, it
   * matches no other. Default false. A type already installed takes it from `define` once.
   */
  readonly optional?: boolean;
};
/** The second identity field as a type gives it; `required` and `unique` default to false. */
type SecondIdentityFieldInput = IdentityFieldInput & {
  readonly required?: boolean;
  readonly unique?: boolean;
};
/** A custom field of a type: everything but its entity, scope and source, which the type sets. */
type TypeFieldInput = Omit<CustomFieldInput, "entity" | "scope" | "source">;
/**
 * What `objectTypes.define(code, schema)` installs: a sector package's type with its identity
 * fields, meter and fields. Every setting but `name` has a default.
 */
type TypeSchema = {
  readonly name: string;
  /** Default: a code labelled "Kod", no second identity. */
  readonly identity?: {
    readonly code?: CodeIdentityFieldInput;
    readonly second?: SecondIdentityFieldInput | null;
  };
  /** Default null (no meter). */
  readonly meterUnit?: MeterUnit | null;
  /** Default 1.500 for a `km` meter, null otherwise. */
  readonly maxDailyIncrease?: number | null;
  /** Default null. */
  readonly averageFactor?: number | null;
  /** The type's own custom fields (`@handijitcom/domain-custom-field`), installed with it. */
  readonly fields?: readonly TypeFieldInput[];
  readonly sort?: number;
};
/** A type the user makes or changes (`objectTypes.save`). */
type TypeInput = TypeSchema & {
  readonly id: AssetTypeId | null;
  /** The version read (ORTAK §3): required with an `id`, refused (`INVALID`) without. */
  readonly version?: number;
  readonly code: string;
};
/**
 * An object to save (`objects.save`). On a change, a field left out (`undefined`) keeps its
 * stored value and `null` clears it; `custom` left out keeps the stored values.
 */
type ObjectInput = {
  readonly id: ObjectId | null;
  /** The version read (ORTAK §3): required with an `id`, refused (`INVALID`) without. */
  readonly version?: number;
  /** Its type; cannot change once saved. */
  readonly typeId: AssetTypeId;
  readonly parentId?: ObjectId | null;
  readonly code: string;
  readonly secondCode?: string | null;
  readonly name?: string;
  readonly status?: ObjectStatus;
  readonly branchId?: string | null;
  readonly capacity?: number | null;
  readonly place?: Ref | null;
  readonly note?: string;
  /** The day it went into service; not after today. */
  readonly inServiceOn?: string | null;
  /** Its meter factor (`Qty4`, 1 to 100 000 000); only for a type with a meter. */
  readonly meterFactor?: number | null;
  /** Where it stands on its parent's floor plan. */
  readonly planRegion?: PlanRegion | null;
  /** The custom values a form or an import gives (merged over the stored ones). */
  readonly custom?: CustomFieldValues;
};
/** What `objects.list` filters by. */
type ObjectListInput = {
  readonly typeIds?: readonly AssetTypeId[];
  /** Absent: anywhere in the tree; null: top objects; an id: its children. */
  readonly parentId?: ObjectId | null;
  /**
   * The branches a user may see (`access`'s scope values): absent or null for every object,
   * a list for the objects of those branches and the ones of no branch.
   */
  readonly branchIds?: readonly string[] | null;
  readonly statuses?: readonly ObjectStatus[];
  /** The objects standing at these places (`place.id`: a customer location's inventory). */
  readonly placeIds?: readonly string[];
  /**
   * The objects in service on or before this day (an age threshold: renewal candidates); an
   * object without `inServiceOn` is left out.
   */
  readonly inServiceBefore?: string;
  /** What the user typed: an exact code first, then each word as a word's beginning. */
  readonly query?: string;
  /** Default 100, at most 1 000. */
  readonly limit?: number;
  readonly offset?: number;
};
/**
 * A row of the ownership history to open or change. On a change, a field left out keeps its
 * stored value and `null` clears it.
 */
type OwnershipInput = {
  readonly id: OwnershipId | null;
  /** The version read (ORTAK §3): required with an `id`, refused (`INVALID`) without. */
  readonly version?: number;
  readonly objectId: ObjectId;
  readonly role: OwnershipRole;
  /** Default type `party.account`. */
  readonly party: {
    readonly type?: string;
    readonly id: string;
  };
  readonly partyName?: string;
  readonly second?: {
    readonly type?: string;
    readonly id: string;
    readonly role: SecondRole;
  } | null;
  readonly secondName?: string;
  readonly fromDate: string;
  readonly toDate?: string | null;
  readonly note?: string;
};
/** A reading to post (`meters.post`). */
type ReadingInput = {
  readonly objectId: ObjectId;
  /** When the meter showed it; default now. */
  readonly at?: string;
  readonly value: number;
  /** What it came from (`workorder.work_order`); posting the same source again is a no-op. */
  readonly source?: Ref | null;
  readonly note?: string;
};
/** A plan rule to save (`plans.save`). */
type PlanInput = {
  readonly id: PlanRuleId | null;
  /** The version read (ORTAK §3): required with an `id`, refused (`INVALID`) without. */
  readonly version?: number;
  readonly objectId: ObjectId;
  readonly name: string;
  readonly kind?: string;
  /** Every N months or days; not with `rule`. */
  readonly interval?: PlanInterval | null;
  /**
   * A `@handijitcom/recurrence` calendar rule instead of `interval` (exactly one of the two, or
   * neither for a meter-only plan); its `start` is the plan's start day.
   */
  readonly rule?: CalendarRule | null;
  readonly meterEvery?: number | null;
  /** Default today; with `rule`, its `start` (another day is refused). */
  readonly startOn?: string;
  /** Default the object's last trusted reading (0 without one) when `meterEvery` is set. */
  readonly startMeter?: number | null;
  /** Default 15. */
  readonly reminderDays?: number;
  readonly active?: boolean;
  readonly note?: string;
};
/**
 * A plan preset a sector package installs (`plans.definePreset`). Every setting but `name` and
 * an interval has a default.
 */
type PlanPresetSchema = {
  readonly name: string;
  readonly kind?: string;
  readonly interval?: PlanInterval | null;
  readonly meterEvery?: number | null;
  /** Default 15. */
  readonly reminderDays?: number;
  /** Default true ("öneri"). */
  readonly suggested?: boolean;
  readonly asOf?: string | null;
  readonly sort?: number;
  readonly note?: string;
};
/**
 * A plan preset the user makes or changes (`plans.savePreset`). On a change, a field left out
 * keeps its stored value and `null` clears it.
 */
type PlanPresetInput = Omit<PlanPresetSchema, "name"> & {
  readonly id: PlanPresetId | null;
  /** The version read (ORTAK §3): required with an `id`, refused (`INVALID`) without. */
  readonly version?: number;
  /** Its type; cannot change once saved. */
  readonly typeId: AssetTypeId;
  readonly code: string;
  readonly name: string;
};
/** A completion of a plan (`plans.complete`). */
type CompletionInput = {
  readonly ruleId: PlanRuleId;
  readonly doneOn: string;
  /** The meter when it was done; default the last trusted reading on or before that day. */
  readonly meter?: number | null;
  /** What it came from (a work order); completing from the same source again is a no-op. */
  readonly source?: Ref | null;
  readonly note?: string;
};
/**
 * A countable resource to save (`countable.save`). On a change, a field left out keeps its stored
 * value and `null` clears it.
 */
type CountableInput = {
  readonly id: CountableId | null;
  /** The version read (ORTAK §3): required with an `id`, refused (`INVALID`) without. */
  readonly version?: number;
  readonly objectId?: ObjectId | null;
  readonly kind: string;
  readonly code: string;
  readonly name?: string;
  readonly count: number;
  readonly outOfService?: number;
  readonly capacityEach?: number | null;
  readonly branchId?: string | null;
  readonly note?: string;
};
/** An occupancy or a promise to open (`occupancy.occupy`, `occupancy.promise`). */
type OccupancyInput = {
  readonly objectId: ObjectId;
  readonly occupant: Ref;
  readonly occupantName?: string;
  readonly fromDate: string;
  readonly toDate?: string | null;
  /** What it is given for (a waiting list application, `leads.application`). */
  readonly source?: Ref | null;
  readonly note?: string;
};

export type {
  AssetEvent,
  AssetEventType,
  CompletionInput,
  CountableInput,
  CodeIdentityFieldInput,
  IdentityFieldInput,
  ObjectInput,
  ObjectListInput,
  OccupancyInput,
  OwnershipInput,
  PlanInput,
  PlanPresetInput,
  PlanPresetSchema,
  ReadingInput,
  Refuse,
  SecondIdentityFieldInput,
  TypeFieldInput,
  TypeInput,
  TypeSchema,
};
