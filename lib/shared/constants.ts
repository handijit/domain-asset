// The closed lists and limits of the module: what its CHECK constraints allow and its service
// checks, in one place.

/** What a meter counts: `@handijitcom/recurrence`'s meter units. */
const METER_UNITS = ["km", "hour", "reading"] as const;

/**
 * Whether an object is in use: in service (hizmette), faulty (arızalı), put aside for a while
 * (pasif), or retired for good (hurda, kullanım dışı).
 */
const OBJECT_STATUSES = ["active", "faulty", "inactive", "retired"] as const;

/** Who holds an object: its owner (malik) or its tenant (kiracı). */
const OWNERSHIP_ROLES = ["owner", "tenant"] as const;

/** The second person of an ownership row: the user driver (kullanıcı sürücü) or a contact. */
const SECOND_ROLES = ["user", "contact"] as const;

/** A stay fills an object; a promise holds it until it expires (süreli söz). */
const OCCUPANCY_KINDS = ["stay", "promise"] as const;

/** Where a plan stands on a day. */
const PLAN_STATUSES = ["ok", "upcoming", "due", "overdue", "inactive"] as const;

/**
 * Why a reading was flagged: below the reading before it (`backward`), above the reading after it
 * (`ahead`, entered late), or more per day than the type allows (`fast`).
 */
const READING_FLAGS = ["backward", "ahead", "fast"] as const;

/** Who made a type. */
const TYPE_SOURCES = ["package", "user"] as const;

/** The entity of an object's custom fields (`@handijitcom/domain-custom-field`). */
const OBJECT_ENTITY = "asset.object";

/** The entity a type's field scope is named after: `asset.type:<id>`. */
const TYPE_ENTITY = "asset.type";

/** The party an ownership row names unless told otherwise. */
const DEFAULT_PARTY_TYPE = "party.account";

/** The daily increase a `km` meter is flagged above unless the type says otherwise. */
const DEFAULT_MAX_DAILY_KM = 1500;

/** The days a plan shows on the reminder list before it is due, unless the rule says otherwise. */
const DEFAULT_REMINDER_DAYS = 15;

/**
 * The forecast from the meter takes the last three trusted readings and needs at least two of
 * them, at least 14 days apart (service engine §4, "sayaçtan tahmini tarih").
 */
const FORECAST = { readings: 3, minReadings: 2, minDays: 14 } as const;

/** The limits a save is checked against (lengths in characters). */
const LIMITS = {
  code: 64,
  name: 200,
  label: 60,
  note: 2000,
  kind: 40,
  /** A meter reading, a threshold, a start reading. */
  meter: 1_000_000_000_000,
  /** A meter step. */
  meterEvery: 1_000_000_000,
  maxDailyIncrease: 1_000_000_000,
  averageFactor: 1000,
  capacity: 1_000_000,
  count: 1_000_000,
  /** recurrence's interval. */
  interval: 999,
  reminderDays: 365,
  listLimit: 1000,
  labelBatch: 10_000,
  refType: 64,
  /** A promise lasts at most a year. */
  promiseDays: 366,
  /** A meter factor (`Qty4`: 10 000 is one): at most 10 000 times. */
  meterFactor: 100_000_000,
  /** The corners of a region on a floor plan image. */
  regionPoints: { min: 3, max: 64 },
  /** How many objects one floor plan save or one occupancy grid takes. */
  batch: 10_000,
  /** The months the work order count of `objects.age` looks back at most. */
  ageMonths: 600,
} as const;

/**
 * A meter factor of one (`Qty4`, ORTAK §4): a meter without its own factor counts its
 * readings as they are.
 */
const METER_FACTOR_ONE = 10_000;

/** A floor plan coordinate runs from 0 to this (`Qty4`: the image's full width or height). */
const PLAN_SCALE = 10_000;

/** The months `objects.age` counts work orders over unless told otherwise ("son 24 ay"). */
const DEFAULT_AGE_MONTHS = 24;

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
};
