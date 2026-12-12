import { uniqueKey } from "@handijitcom/data";
import { toUpperTr } from "@handijitcom/tr";

/**
 * An identity value as it is stored: surrounding space trimmed and runs of space made one; with
 * `compact`, every space removed and the letters upper-cased by the Turkish rule, as a plate or a
 * serial number is kept (ORTAK §6: "34 abc 123" → "34ABC123").
 */
const normalizeIdentity = (value: string, compact: boolean): string => {
  const trimmed = value.trim().replace(/\s+/g, " ");
  return compact ? toUpperTr(trimmed.replace(/ /g, "")) : trimmed;
};

/**
 * The folded key a stored identity value is unique and found by (`code_key`; `@handijitcom/data`'s
 * `uniqueKey`): Turkish letters folded, upper case. "IŞIK" and "ışık" give one key.
 */
const identityKey = (value: string): string => uniqueKey(value);

/**
 * The keys a typed text may be found by: as written, and without its spaces (a plate typed as
 * "34 abc 123" finds the stored "34ABC123"). Empty for blank text.
 */
const lookupKeys = (text: string): string[] => {
  const written = identityKey(normalizeIdentity(text, false));
  if (written === "") return [];
  const compact = identityKey(normalizeIdentity(text, true));
  return written === compact ? [written] : [written, compact];
};

export { identityKey, lookupKeys, normalizeIdentity };
