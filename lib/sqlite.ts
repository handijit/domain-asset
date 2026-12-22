// The data process's entry: the module's tables and their migration on `@handijitcom/data`, and
// the registry's service over the host's data context. It runs where the database is (Electron's
// utility process, or Node in a test).
export type {
  AssetServiceOptions,
  WorkOrderCountQuery,
} from "./sqlite/context";
export type { MetersPart } from "./sqlite/meters";
export type {
  LabelAssignment,
  ObjectNode,
  ObjectsPart,
  PlanPlacement,
} from "./sqlite/objects";
export type { Holders, OwnershipPart } from "./sqlite/ownership";
export type { DueQuery, PlansPart } from "./sqlite/plans";
export type { CountablePart, OccupancyPart } from "./sqlite/resources";
export {
  ASSET_MODULE,
  ASSET_SCHEMA_SQL,
  ASSET_SCHEMA_STEPS,
  ASSET_SCHEMA_VERSION,
  assetSchemaVersion,
  migrateAssetSchema,
} from "./sqlite/schema";
export type { MigrateAssetOptions } from "./sqlite/schema";
export { createAssetService } from "./sqlite/service";
export type { AssetService } from "./sqlite/service";
export type { SubjectMove, SubjectMover } from "./sqlite/subject-move";
export { ASSET_TABLES } from "./sqlite/tables";
export { typeScope } from "./sqlite/types";
export type { TypesPart } from "./sqlite/types";
