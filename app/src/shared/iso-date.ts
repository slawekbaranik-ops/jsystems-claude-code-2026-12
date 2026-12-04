import { z } from "zod";

/** ISO calendar date, `YYYY-MM-DD`. */
export type IsoDate = string;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** True for a string `YYYY-MM-DD` that is a real calendar date. Pure; never reads the clock. */
export function isIsoDate(s: unknown): s is IsoDate {
  if (typeof s !== "string") return false;
  const m = ISO_DATE_RE.exec(s);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  return day <= daysInMonth(year, month);
}

/** Builds an ISO-date schema with a custom (Polish) message for missing or invalid input. */
export function makeIsoDateSchema(message = "Nieprawidłowa data") {
  return z.string({ error: message }).refine(isIsoDate, { error: message });
}

export const isoDateSchema = makeIsoDateSchema();
