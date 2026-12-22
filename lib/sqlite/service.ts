import type { DataContext } from "@handijitcom/data/sqlite";

import type { ObjectId } from "@handijitcom/domain-asset";

import { makeInternals } from "./context";
import type { AssetServiceOptions } from "./context";
import { createMeters } from "./meters";
import type { MetersPart } from "./meters";
import { createObjects } from "./objects";
import type { ObjectsPart } from "./objects";
import { createOwnership } from "./ownership";
import type { OwnershipPart } from "./ownership";
import { createPlans } from "./plans";
import type { PlansPart } from "./plans";
import { createCountable, createOccupancy } from "./resources";
import type { CountablePart, OccupancyPart } from "./resources";
import { createObjectSearch } from "./search";
import { createTypes } from "./types";
import type { TypesPart } from "./types";
import { createSubjectMover } from "./subject-move";
import type { SubjectMover } from "./subject-move";

/** The single-object registry's service face (`createAssetService`). */
type AssetService = {
  readonly objectTypes: TypesPart;
  readonly objects: ObjectsPart;
  readonly ownership: OwnershipPart;
  readonly meters: MetersPart;
  readonly plans: PlansPart;
  readonly countable: CountablePart;
  readonly occupancy: OccupancyPart;
};

/**
 * The registry's service face over one file's data context, after
 * `migrateDataTables`, `@handijitcom/domain-custom-field`'s `migrateCustomFieldSchema` and
 * `migrateAssetSchema`. Every write goes through `@handijitcom/data`'s record store (common
 * columns, the optimistic lock, soft delete, the journal) in the context's transaction and
 * tells `onEvent` inside it; a refusal is an `AssetError`.
 */
const createAssetService = (
  context: DataContext,
  options: AssetServiceOptions = {}
): AssetService & SubjectMover => {
  const x = makeInternals(context, options);
  const objectTypes = createTypes(x);
  const search = createObjectSearch(x);
  const plans = createPlans(x);
  const meters = createMeters(x, objectTypes, (objectId: ObjectId) => {
    plans.rebuild([objectId]);
  });
  return Object.freeze({
    ...createSubjectMover(context),
    objectTypes: Object.freeze(objectTypes),
    objects: Object.freeze(createObjects(x, objectTypes, search)),
    ownership: Object.freeze(createOwnership(x)),
    meters: Object.freeze(meters),
    plans: Object.freeze(plans),
    countable: Object.freeze(createCountable(x)),
    occupancy: Object.freeze(createOccupancy(x)),
  });
};

export { createAssetService };
export type { AssetService, AssetServiceOptions };
