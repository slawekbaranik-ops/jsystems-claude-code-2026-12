import { isIsoDate, type IsoDate } from "@/shared/iso-date";

const MS_PER_DAY = 86_400_000;

function parse(iso: string): { y: number; m: number; d: number } {
  if (!isIsoDate(iso)) throw new Error(`Invalid ISO date: ${String(iso)}`);
  return { y: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)), d: Number(iso.slice(8, 10)) };
}

function utcMs(iso: string): number {
  const { y, m, d } = parse(iso);
  return utcFromParts(y, m - 1, d);
}

/** Date.UTC maps years 0-99 to 1900-1999; setUTCFullYear does not. */
function utcFromParts(year: number, monthIndex: number, day: number): number {
  const dt = new Date(0);
  dt.setUTCFullYear(year, monthIndex, day);
  return dt.getTime();
}

function pad(n: number, len: number): string {
  return String(n).padStart(len, "0");
}

/** Whole calendar days from `fromIso` to `toIso` (UTC date-only); negative when `toIso` is earlier. */
export function daysBetween(fromIso: IsoDate, toIso: IsoDate): number {
  return Math.round((utcMs(toIso) - utcMs(fromIso)) / MS_PER_DAY);
}

/** Adds `n` calendar months, keeping the day and clamping to the end of the target month. */
export function addMonthsClamped(iso: IsoDate, n: number): IsoDate {
  const { y, m, d } = parse(iso);
  const total = y * 12 + (m - 1) + n;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  const lastDay = new Date(utcFromParts(year, month, 0)).getUTCDate();
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(Math.min(d, lastDay), 2)}`;
}

/** Lexicographic-safe comparison of ISO dates: negative, 0 or positive. */
export function compareIso(a: IsoDate, b: IsoDate): number {
  return utcMs(a) - utcMs(b);
}

/** Inclusive batch check; `null` when the entry has no batch limits. */
export function isWithinBatch(
  purchase: IsoDate,
  batchFrom: IsoDate | null,
  batchTo: IsoDate | null,
): boolean | null {
  if (batchFrom === null && batchTo === null) return null;
  if (batchFrom !== null && compareIso(purchase, batchFrom) < 0) return false;
  if (batchTo !== null && compareIso(purchase, batchTo) > 0) return false;
  return true;
}
