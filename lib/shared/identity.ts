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

/** The words a user writes where a device has no readable number: "yok", "seri no yok", "bilinmiyor". */
const NO_IDENTITY =
  /^(?:SERI|IMEI|SASI|KIMLIK|PLAKA)?(?:NO|NUMARASI)?(?:YOK|BILINMIYOR|BILINMEYEN|OKUNMUYOR|OKUNMADI|BELIRSIZ)$/;

/**
 * Whether a text says there is no identity: blank, only signs ("-", "..."), or the words for it.
 * Two devices whose numbers are both "yok" are not one device.
 */
const isNoIdentity = (text: string): boolean => {
  const word = identityKey(text).replace(/[^\p{L}\p{N}]/gu, "");
  return word === "" || NO_IDENTITY.test(word);
};

export { identityKey, isNoIdentity, lookupKeys, normalizeIdentity };
