// The pure entry: the module's vocabularies, limits, texts and errors, the identity rule of an
// object's codes, the suspicious-reading rule, a plan's state and status, an object's age and the
// floor plan region check. It loads in Electron's main process, the data process, a renderer and
// Node alike: `@handijitcom/date` does the day arithmetic, `@handijitcom/recurrence` the
// calendar and meter steps, `@handijitcom/app-kit` fills its texts and `@handijitcom/data` gives
// its error class and folded keys.
export {
  addMonths,
  ageOn,
  fullMonthsBetween,
  monthsWindow,
} from "./shared/age";
export {
  DEFAULT_AGE_MONTHS,
  DEFAULT_MAX_DAILY_KM,
  DEFAULT_PARTY_TYPE,
  DEFAULT_REMINDER_DAYS,
  FORECAST,
  LIMITS,
  METER_FACTOR_ONE,
  METER_UNITS,
  OBJECT_ENTITY,
  OBJECT_STATUSES,
  OCCUPANCY_KINDS,
  OWNERSHIP_ROLES,
  PLAN_SCALE,
  PLAN_STATUSES,
  READING_FLAGS,
  SECOND_ROLES,
  TYPE_ENTITY,
  TYPE_SOURCES,
} from "./shared/constants";
export {
  ASSET_REFUSAL_CODES,
  AssetError,
  assetError,
  invalidFields,
  isAssetError,
  reviveAssetError,
} from "./shared/errors";
export type { AssetErrorCode, AssetRefusal } from "./shared/errors";
export {
  identityKey,
  isNoIdentity,
  lookupKeys,
  normalizeIdentity,
} from "./shared/identity";
export { judgeReading, meterUsage } from "./shared/meter";
export type { JudgeInput, Neighbour, Usage } from "./shared/meter";
export { calendarRule, planStateOf, planStatusOf } from "./shared/plan";
export type { PlanStateInput } from "./shared/plan";
export { isPlanRegion } from "./shared/region";
export { ASSET_TEXTS, mergeAssetTexts } from "./shared/texts";
export type { AssetTextOverrides, AssetTexts } from "./shared/texts";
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
} from "./types/ids";
export type {
  AssetEvent,
  AssetEventType,
  CompletionInput,
  CountableInput,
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
  CodeIdentityFieldInput,
  SecondIdentityFieldInput,
  TypeFieldInput,
  TypeInput,
  TypeSchema,
} from "./types/inputs";
export type {
  AssetObject,
  AssetType,
  Countable,
  CountableAvailability,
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
  CodeIdentityField,
  SecondIdentityField,
  SecondRole,
  TypeRevision,
  TypeSource,
} from "./types/model";
