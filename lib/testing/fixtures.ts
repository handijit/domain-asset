import type {
  AssetEvent,
  AssetEventType,
  TypeSchema,
} from "@handijitcom/domain-asset";

/**
 * The vehicle type a service program installs (Oto Servis `arac`): the plate as its code and
 * the chassis number as its unique second identity, both kept without spaces, a `km` meter
 * flagged above 1.500 km a day. `fields` adds custom fields.
 */
const vehicleTypeSchema = (
  overrides: Partial<TypeSchema> = {}
): TypeSchema => ({
  name: "Araç",
  identity: {
    code: { label: "Plaka", compact: true },
    second: { label: "Şasi no", compact: true, unique: true },
  },
  meterUnit: "km",
  maxDailyIncrease: 1500,
  ...overrides,
});

/** The classroom type of a course program (Kurs `derslik`): a room number, no meter. */
const classroomTypeSchema = (
  overrides: Partial<TypeSchema> = {}
): TypeSchema => ({
  name: "Derslik",
  identity: { code: { label: "Derslik no" } },
  ...overrides,
});

/** A refusal a test hook gives: the event type, which of them, and the sentence. */
type TestRefusal = {
  readonly type: AssetEventType;
  readonly when?: (event: AssetEvent) => boolean;
  readonly message: string;
};

/** The event log of a test (`createEventLog`). */
type EventLog = {
  /** The service's `onEvent`. */
  readonly onEvent: (event: AssetEvent) => void;
  /** Every event so far, in order. */
  readonly events: AssetEvent[];
  /** The recorded events of one type. */
  readonly of: <T extends AssetEventType>(
    type: T
  ) => Extract<AssetEvent, { type: T }>[];
  /** Refuses every later event of `type` that `when` accepts (an event that carries `refuse`). */
  readonly refuse: (refusal: TestRefusal) => void;
};

/**
 * Records every event of a service (`onEvent`) and refuses the ones a test names, as an
 * engine's hooks would (an object with open work orders).
 */
const createEventLog = (): EventLog => {
  const events: AssetEvent[] = [];
  const refusals: TestRefusal[] = [];
  return {
    events,
    onEvent: (event) => {
      events.push(event);
      if (!("refuse" in event)) return;
      for (const refusal of refusals)
        if (refusal.type === event.type && (refusal.when?.(event) ?? true))
          event.refuse(refusal.message);
    },
    of: <T extends AssetEventType>(type: T) =>
      events.filter(
        (event): event is Extract<AssetEvent, { type: T }> =>
          event.type === type
      ),
    refuse: (refusal) => {
      refusals.push(refusal);
    },
  };
};

export { classroomTypeSchema, createEventLog, vehicleTypeSchema };
export type { EventLog, TestRefusal };
