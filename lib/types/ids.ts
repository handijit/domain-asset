import type { Id } from "@handijitcom/data";

/** An object type: Araç, Derslik, Daire (`asset_type`). */
type AssetTypeId = Id<"asset.type">;
/** One revision of a type's field schema (`asset_type_revision`). */
type TypeRevisionId = Id<"asset.type_revision">;
/** A single object: a vehicle, a classroom, a flat, a bed (`asset_object`). */
type ObjectId = Id<"asset.object">;
/** A row of an object's ownership history (`asset_ownership`). */
type OwnershipId = Id<"asset.ownership">;
/** A row of the meter reading ledger (`asset_meter_reading`). */
type ReadingId = Id<"asset.meter_reading">;
/** A periodic plan rule of an object (`asset_plan_rule`). */
type PlanRuleId = Id<"asset.plan_rule">;
/** A plan preset of a type: the rules its objects get (`asset_plan_preset`). */
type PlanPresetId = Id<"asset.plan_preset">;
/** A row of the plan completion ledger (`asset_plan_completion`). */
type CompletionId = Id<"asset.plan_completion">;
/** A countable resource: eight machines, six lanes (`asset_countable`). */
type CountableId = Id<"asset.countable">;
/** An occupancy or a timed promise of an object (`asset_occupancy`). */
type OccupancyId = Id<"asset.occupancy">;

export type {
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
};
