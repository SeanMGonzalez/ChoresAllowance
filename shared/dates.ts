// Calendar math on plain "YYYY-MM-DD" strings. Everything is done in UTC on the
// date string itself, so there are no DST or local-timezone surprises. The family's
// timezone only matters when asking "what day is it today?".

import type { PeriodType, Weekday } from "./types.js";

export type DateStr = string;

function toUTC(d: DateStr): Date {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day));
}

function fromUTC(dt: Date): DateStr {
  return dt.toISOString().slice(0, 10);
}

export function todayIn(timezone: string, now: Date = new Date()): DateStr {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function addDays(d: DateStr, n: number): DateStr {
  const dt = toUTC(d);
  dt.setUTCDate(dt.getUTCDate() + n);
  return fromUTC(dt);
}

/** 0 = Sunday .. 6 = Saturday */
export function dayOfWeek(d: DateStr): number {
  return toUTC(d).getUTCDay();
}

export function daysBetween(a: DateStr, b: DateStr): number {
  return Math.round((toUTC(b).getTime() - toUTC(a).getTime()) / 86_400_000);
}

export function datesInRange(start: DateStr, end: DateStr): DateStr[] {
  const out: DateStr[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

export interface PeriodRange {
  key: string;
  type: PeriodType;
  start: DateStr;
  end: DateStr;
}

/** Period keys: "W2026-11-30" (week starting that date) or "M2026-12" (calendar month). */
export function periodFor(d: DateStr, type: PeriodType, weekStartsOn: Weekday): PeriodRange {
  if (type === "month") {
    const ym = d.slice(0, 7);
    const start = `${ym}-01`;
    const dt = toUTC(start);
    dt.setUTCMonth(dt.getUTCMonth() + 1);
    dt.setUTCDate(0);
    return { key: `M${ym}`, type, start, end: fromUTC(dt) };
  }
  const offset = (dayOfWeek(d) - weekStartsOn + 7) % 7;
  const start = addDays(d, -offset);
  return { key: `W${start}`, type, start, end: addDays(start, 6) };
}

export function periodFromKey(key: string): PeriodRange {
  if (key.startsWith("M")) {
    return periodFor(`${key.slice(1)}-01`, "month", 0);
  }
  const start = key.slice(1);
  return { key, type: "week", start, end: addDays(start, 6) };
}

export function shiftPeriod(key: string, delta: number, weekStartsOn: Weekday): PeriodRange {
  const p = periodFromKey(key);
  if (p.type === "week") return periodFor(addDays(p.start, 7 * delta), "week", weekStartsOn);
  const dt = toUTC(p.start);
  dt.setUTCMonth(dt.getUTCMonth() + delta);
  return periodFor(fromUTC(dt), "month", weekStartsOn);
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function dayName(d: DateStr): string {
  return DAY_NAMES[dayOfWeek(d)];
}

export function shortDate(d: DateStr): string {
  const [, m, day] = d.split("-").map(Number);
  return `${MONTHS[m - 1]} ${day}`;
}

export function periodLabel(p: PeriodRange): string {
  if (p.type === "month") {
    const [y, m] = p.start.split("-").map(Number);
    return `${MONTHS[m - 1]} ${y}`;
  }
  return `${shortDate(p.start)} – ${shortDate(p.end)}`;
}

export { DAY_NAMES };

export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
