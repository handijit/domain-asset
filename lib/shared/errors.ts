import { fillText } from "@handijitcom/app-kit";
import { isServiceError, ServiceError } from "@handijitcom/data";
import type {
  FieldIssue,
  ServiceErrorOptions,
  ServiceFailure,
} from "@handijitcom/data";

import type { AssetTexts } from "./texts";

/**
 * Why an operation was refused, in the refusal codes every package shares (ORTAK §10):
 *
 * - `INVALID`: an input to correct (`fields` names each field and what to do).
 * - `NOT_FOUND`: the record does not exist (any more).
 * - `CONFLICT`: another live record already holds the place (an ownership row of the same role
 *   on those days), or the readings give a use too large to count.
 * - `WRONG_STATUS`: the record's state does not take the change (a voided reading or
 *   completion, a reading that is not flagged or already confirmed, a stay that is no promise,
 *   a promise that lapsed).
 * - `BLOCKED`: something stands on the record (objects of a type, children of an object, an
 *   engine's veto of a removal, an object full on those days).
 *
 * `details.reason` names the refusal (`AssetRefusal`). A stale `version` is data's
 * `VERSION_CONFLICT`.
 */
type AssetErrorCode =
  "INVALID" | "NOT_FOUND" | "CONFLICT" | "WRONG_STATUS" | "BLOCKED";

/** The code of each refusal (`details.reason`): `invalid`, or the sentence's place in the texts. */
const ASSET_REFUSAL_CODES = Object.freeze({
  invalid: "INVALID",
  "common.versionRequired": "INVALID",
  "types.fieldsRefused": "INVALID",
  "objects.typeRequired": "INVALID",
  "objects.parentMissing": "INVALID",
  "objects.cycle": "INVALID",
  "objects.labelBatch": "INVALID",
  "objects.labelPrefix": "INVALID",
  "objects.batch": "INVALID",
  "meters.noMeter": "INVALID",
  "types.notFound": "NOT_FOUND",
  "objects.notFound": "NOT_FOUND",
  "ownership.notFound": "NOT_FOUND",
  "meters.notFound": "NOT_FOUND",
  "plans.notFound": "NOT_FOUND",
  "plans.completionNotFound": "NOT_FOUND",
  "plans.presetNotFound": "NOT_FOUND",
  "countable.notFound": "NOT_FOUND",
  "occupancy.notFound": "NOT_FOUND",
  "ownership.overlap": "CONFLICT",
  "meters.consumptionTooLarge": "CONFLICT",
  "meters.alreadyVoided": "WRONG_STATUS",
  "meters.notFlagged": "WRONG_STATUS",
  "meters.alreadyConfirmed": "WRONG_STATUS",
  "plans.alreadyVoided": "WRONG_STATUS",
  "occupancy.notPromise": "WRONG_STATUS",
  "occupancy.expired": "WRONG_STATUS",
  "types.inUse": "BLOCKED",
  "objects.hasChildren": "BLOCKED",
  "objects.removeRefused": "BLOCKED",
  "occupancy.full": "BLOCKED",
} as const satisfies Record<string, AssetErrorCode>);

/** The refusal behind an error, in its `details.reason`. */
type AssetRefusal = keyof typeof ASSET_REFUSAL_CODES;

/**
 * A refusal with a sentence for the user (`message`, Turkish by default, from the program's
 * texts), a `code` (ORTAK §10), the fields to correct and `details.reason`:
 * `@handijitcom/data`'s `ServiceError`, so the data process's bridge carries it to a screen with
 * its class, code, fields and details. A programmer's mistake (a wrong type) is a `TypeError`
 * instead.
 */
class AssetError extends ServiceError<AssetErrorCode> {
  constructor(
    message: string,
    code: AssetErrorCode,
    options: ServiceErrorOptions = {}
  ) {
    super(message, code, options);
    this.name = "AssetError";
  }
}

/** True for an `AssetError`, also one from another copy of this package or another process. */
const isAssetError = (value: unknown): value is AssetError =>
  isServiceError(value, "AssetError");

/** An `AssetError` rebuilt from a failure that crossed a process (data's service client). */
const reviveAssetError = (failure: ServiceFailure): AssetError =>
  new AssetError(failure.message, failure.code as AssetErrorCode, {
    fields: failure.fields,
    details: failure.details,
  });

/** A refusal of several fields at once (`invalid`): the first issue's sentence is the message. */
const invalidFields = (
  issues: readonly FieldIssue[],
  fallback: string
): AssetError =>
  new AssetError(issues[0]?.message ?? fallback, "INVALID", {
    fields: [...issues],
    details: { reason: "invalid" },
  });

/**
 * An `AssetError` for a refusal: the sentence at the reason's place in `texts` with `values`
 * filled in (or `message`, an engine's own sentence), its code, the field to correct and
 * `details.reason`.
 */
const assetError = (
  texts: AssetTexts,
  reason: Exclude<AssetRefusal, "invalid">,
  {
    values = {},
    field,
    message,
  }: {
    values?: Readonly<Record<string, string | number>>;
    field?: string;
    message?: string;
  } = {}
): AssetError => {
  const [section, key] = reason.split(".") as [string, string];
  const sentence =
    message ??
    fillText(
      (texts as unknown as Record<string, Record<string, string>>)[section]![
        key
      ] as string,
      values
    );
  return new AssetError(sentence, ASSET_REFUSAL_CODES[reason], {
    fields: field === undefined ? [] : [{ field, message: sentence }],
    details: { reason },
  });
};

export {
  ASSET_REFUSAL_CODES,
  AssetError,
  assetError,
  invalidFields,
  isAssetError,
  reviveAssetError,
};
export type { AssetErrorCode, AssetRefusal };
