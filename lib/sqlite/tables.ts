import { defineTable, schemaTable } from "@handijitcom/data";
import { customValueColumns } from "@handijitcom/domain-custom-field";

const PREFIX = "asset_";

// The module's tables as `@handijitcom/data`'s table registry knows them (ORTAK §2): each one's
// class, its columns with their types, its folded business keys, its bond columns and the fields
// folded into `search`. The store, the sync and the export archive read these declarations;
// `ASSET_SCHEMA_SQL` makes the same tables.

const type = defineTable({
  name: "asset_type",
  prefix: PREFIX,
  class: "main",
  columns: {
    code: { type: "text", specName: "kod" },
    code_key: { type: "text", businessKey: "code" },
    name: { type: "text", specName: "ad" },
    identity: { type: "json", specName: "kimlik_alani_adi" },
    meter_unit: { type: "text", nullable: true, specName: "sayac_birimi" },
    max_daily_increase: { type: "integer", nullable: true },
    average_factor: { type: "integer", nullable: true },
    field_revision: { type: "integer", specName: "alan_semasi_surumu" },
    source: { type: "text" },
    sort: { type: "integer" },
  },
  description:
    "An object type (Araç, Derslik, Daire): its identity fields, meter unit, suspicious-reading limits and current field schema revision.",
});

const typeRevision = defineTable({
  name: "asset_type_revision",
  prefix: PREFIX,
  class: "ledger",
  columns: {
    type_id: { type: "id", references: "asset_type" },
    revision: { type: "integer" },
    fields: { type: "json", specName: "alan_semasi" },
    digest: { type: "hash" },
  },
  description:
    "One revision of a type's field schema: the custom fields its objects saw from then on (append only).",
});

const object = defineTable({
  name: "asset_object",
  prefix: PREFIX,
  class: "main",
  columns: {
    type_id: { type: "id", references: "asset_type", specName: "tur_id" },
    parent_id: {
      type: "id",
      nullable: true,
      references: "asset_object",
      specName: "ust_nesne_id",
    },
    code: { type: "text", specName: "kimlik_no" },
    code_key: { type: "text", businessKey: "code" },
    second_code: {
      type: "text",
      nullable: true,
      specName: "ikinci_kimlik_no",
    },
    second_code_key: { type: "text", nullable: true },
    name: { type: "text", specName: "ad" },
    status: { type: "text", specName: "durum" },
    branch_id: { type: "id", nullable: true, specName: "sube_id" },
    capacity: { type: "integer", nullable: true, specName: "kapasite" },
    place_type: { type: "text", nullable: true },
    place_id: { type: "id", nullable: true, specName: "lokasyon_id" },
    label_code: { type: "text", nullable: true, specName: "etiket_kodu" },
    label_code_key: {
      type: "text",
      nullable: true,
      businessKey: "label_code",
    },
    note: { type: "text", specName: "konum_notu" },
    field_revision: { type: "integer" },
    ...customValueColumns(),
    in_service_on: { type: "date", nullable: true, specName: "kurulum_tarihi" },
    meter_factor: {
      type: "integer",
      nullable: true,
      scale: "qty4",
      specName: "carpan",
    },
    plan_region: { type: "json", nullable: true, specName: "plan_konumu" },
  },
  search: ["code", "second_code", "name", "label_code", "custom_search"],
  description:
    "A single object (a vehicle, a classroom, a flat, a bed) in the object tree: its type, identity, branch, capacity, label code, day in service, meter factor, floor plan region and custom values.",
});

const searchRow = defineTable({
  name: "asset_search_row",
  prefix: PREFIX,
  class: "auxiliary",
  columns: {
    rowid: { type: "integer" },
    object_id: { type: "id" },
  },
  key: ["rowid"],
  description:
    "This installation's integer key of an object in the full-text index (explicit, so a VACUUM keeps it).",
});

const ownership = defineTable({
  name: "asset_ownership",
  prefix: PREFIX,
  class: "main",
  columns: {
    object_id: {
      type: "id",
      references: "asset_object",
      specName: "nesne_id",
    },
    role: { type: "text" },
    party_type: { type: "text" },
    party_id: { type: "id", specName: "hesap_id" },
    party_name: { type: "text" },
    second_type: { type: "text", nullable: true },
    second_id: { type: "id", nullable: true },
    second_role: { type: "text", nullable: true },
    second_name: { type: "text" },
    from_date: { type: "date", specName: "baslangic" },
    to_date: { type: "date", nullable: true, specName: "bitis" },
    note: { type: "text" },
  },
  description:
    "A row of an object's ownership history: its owner or tenant from one day to another, and a second person (the user driver).",
});

const meterReading = defineTable({
  name: "asset_meter_reading",
  prefix: PREFIX,
  class: "ledger",
  columns: {
    object_id: {
      type: "id",
      references: "asset_object",
      specName: "nesne_id",
    },
    kind: { type: "text" },
    read_at: { type: "instant", specName: "tarih" },
    value: { type: "integer", specName: "deger" },
    unit: { type: "text" },
    source_type: { type: "text", nullable: true },
    source_id: { type: "id", nullable: true, specName: "kaynak_is_emri_id" },
    flag: { type: "text", nullable: true, specName: "supheli" },
    target_id: {
      type: "id",
      nullable: true,
      references: "asset_meter_reading",
    },
    note: { type: "text" },
    voided_by: {
      type: "id",
      nullable: true,
      link: true,
      references: "asset_meter_reading",
    },
    confirmed_by: {
      type: "id",
      nullable: true,
      link: true,
      references: "asset_meter_reading",
    },
  },
  description:
    "The meter reading ledger: readings with their suspicious flag, and the rows that void or confirm one (append only; bond columns voided_by and confirmed_by).",
});

const planPreset = defineTable({
  name: "asset_plan_preset",
  prefix: PREFIX,
  class: "main",
  columns: {
    type_id: { type: "id", references: "asset_type", specName: "tur_id" },
    code: { type: "text" },
    code_key: { type: "text", businessKey: "code" },
    name: { type: "text" },
    kind: { type: "text", specName: "is_turu" },
    interval_unit: { type: "text", nullable: true },
    interval_every: { type: "integer", nullable: true, specName: "aralik" },
    meter_every: { type: "integer", nullable: true, specName: "aralik_sayac" },
    reminder_days: { type: "integer", specName: "hatirlatma_gunu" },
    suggested: { type: "boolean", specName: "oneri" },
    as_of: { type: "date", nullable: true },
    source: { type: "text" },
    sort: { type: "integer" },
    note: { type: "text" },
  },
  description:
    "A plan preset of an object type (control, refill, test; the sector's planDefaults): a rule its objects get, marked as a suggestion and dated.",
});

const planRule = defineTable({
  name: "asset_plan_rule",
  prefix: PREFIX,
  class: "main",
  columns: {
    object_id: {
      type: "id",
      references: "asset_object",
      specName: "nesne_id",
    },
    name: { type: "text", specName: "ad" },
    name_sort: { type: "text" },
    kind: { type: "text", specName: "is_turu" },
    interval_unit: { type: "text", nullable: true, specName: "aralik_birimi" },
    interval_every: { type: "integer", nullable: true, specName: "aralik_gun" },
    calendar_rule: { type: "json", nullable: true, specName: "tekrar_kurali" },
    meter_every: { type: "integer", nullable: true, specName: "aralik_sayac" },
    start_on: { type: "date" },
    start_meter: { type: "integer", nullable: true },
    reminder_days: { type: "integer", specName: "hatirlatma_gunu" },
    active: { type: "boolean" },
    note: { type: "text" },
    preset_id: {
      type: "id",
      nullable: true,
      references: "asset_plan_preset",
    },
  },
  description:
    "A periodic plan rule of an object: a month or day interval or a @handijitcom/recurrence calendar rule, a meter interval, whichever first, and the reminder days.",
});

const planCompletion = defineTable({
  name: "asset_plan_completion",
  prefix: PREFIX,
  class: "ledger",
  columns: {
    rule_id: { type: "id", references: "asset_plan_rule" },
    object_id: { type: "id", references: "asset_object" },
    kind: { type: "text" },
    done_on: { type: "date", specName: "son_tarih" },
    meter: { type: "integer", nullable: true },
    source_type: { type: "text", nullable: true },
    source_id: { type: "id", nullable: true },
    target_id: {
      type: "id",
      nullable: true,
      references: "asset_plan_completion",
    },
    note: { type: "text" },
    voided_by: {
      type: "id",
      nullable: true,
      link: true,
      references: "asset_plan_completion",
    },
  },
  description:
    "The plan completion ledger: each time a plan's work was done (append only; bond column voided_by).",
});

const planState = defineTable({
  name: "asset_plan_state",
  prefix: PREFIX,
  class: "derived",
  columns: {
    rule_id: { type: "id" },
    object_id: { type: "id" },
    last_done_on: { type: "date", nullable: true },
    last_done_meter: { type: "integer", nullable: true },
    next_on: { type: "date", nullable: true },
    next_meter: { type: "integer", nullable: true },
    current_meter: { type: "integer", nullable: true },
    usage_delta: { type: "integer", nullable: true },
    usage_days: { type: "integer", nullable: true },
    forecast_on: { type: "date", nullable: true },
    due_on: { type: "date", nullable: true },
    remind_on: { type: "date", nullable: true },
    meter_due: { type: "boolean" },
  },
  key: ["rule_id"],
  description:
    "Each plan's last completion, next day and threshold, forecast and due day, rebuilt from the rules, completions and readings (never synced).",
});

const countable = defineTable({
  name: "asset_countable",
  prefix: PREFIX,
  class: "main",
  columns: {
    object_id: {
      type: "id",
      nullable: true,
      references: "asset_object",
      specName: "birim_id",
    },
    kind: { type: "text", specName: "tur" },
    code: { type: "text" },
    code_key: { type: "text", businessKey: "code" },
    name: { type: "text" },
    count: { type: "integer", specName: "adet" },
    out_of_service: { type: "integer", specName: "kullanim_disi_adet" },
    capacity_each: { type: "integer", nullable: true },
    branch_id: { type: "id", nullable: true },
    note: { type: "text" },
  },
  search: ["code", "name", "kind"],
  description:
    "A countable resource (eight machines, six lanes, twelve instruments): its count, the count out of service and the people one takes.",
});

const occupancy = defineTable({
  name: "asset_occupancy",
  prefix: PREFIX,
  class: "main",
  columns: {
    object_id: { type: "id", references: "asset_object" },
    kind: { type: "text" },
    occupant_type: { type: "text" },
    occupant_id: { type: "id" },
    occupant_name: { type: "text" },
    from_date: { type: "date" },
    to_date: { type: "date", nullable: true },
    expires_at: { type: "instant", nullable: true },
    note: { type: "text" },
    source_type: { type: "text", nullable: true },
    source_id: { type: "id", nullable: true, specName: "basvuru_id" },
    closed_at: { type: "instant", nullable: true },
  },
  description:
    "An object filled by a record (a bed by a resident, a flat by a tenant) or promised to one until a deadline (süreli söz), with the application it was promised for and when a lapsed promise was released.",
});

/** Every table of the module, in sync order (a referenced table before its referrers). */
const ASSET_TABLES = Object.freeze({
  type,
  typeRevision,
  object,
  searchRow,
  ownership,
  meterReading,
  planPreset,
  planRule,
  planCompletion,
  planState,
  countable,
  occupancy,
  schema: schemaTable(PREFIX),
});

export { ASSET_TABLES };
