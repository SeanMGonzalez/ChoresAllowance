// Turns chore definitions into concrete occurrences for a period.

import { addDays, datesInRange, dayOfWeek, type DateStr, type PeriodRange } from "./dates.js";
import type { Chore } from "./types.js";

export interface Occurrence {
  /** Deterministic Firestore doc id, so re-syncing never duplicates. */
  id: string;
  choreId: string;
  kidId: string;
  periodKey: string;
  availableFrom: DateStr;
  dueDate: DateStr;
  /** "(2 of 3)" suffix for chores done several times a week. */
  label: string;
}

/**
 * Windows for weekly chores. A weekly period is one window. A monthly period is
 * split into four windows starting on the 1st, 8th, 15th and 22nd (the last one
 * runs to the end of the month), so a weekly chore happens exactly 4x per month.
 */
export function weeklyWindows(period: PeriodRange): Array<{ start: DateStr; end: DateStr }> {
  if (period.type === "week") return [{ start: period.start, end: period.end }];
  return [0, 7, 14, 21].map((offset, i) => ({
    start: addDays(period.start, offset),
    end: i === 3 ? period.end : addDays(period.start, offset + 6),
  }));
}

export function occurrencesFor(chore: Chore, kidId: string, period: PeriodRange): Occurrence[] {
  const base = { choreId: chore.id, kidId, periodKey: period.key };
  const mk = (from: DateStr, due: DateStr, n: number, label = ""): Occurrence => ({
    ...base,
    id: `${period.key}__${chore.id}__${kidId}__${due}__${n}`,
    availableFrom: from,
    dueDate: due,
    label,
  });

  switch (chore.frequency) {
    case "daily": {
      const days = chore.days && chore.days.length ? chore.days : [0, 1, 2, 3, 4, 5, 6];
      return datesInRange(period.start, period.end)
        .filter((d) => days.includes(dayOfWeek(d)))
        .map((d) => mk(d, d, 1));
    }
    case "weekly": {
      const times = Math.max(1, Math.min(7, chore.timesPerWeek ?? 1));
      return weeklyWindows(period).flatMap((w) =>
        Array.from({ length: times }, (_, i) =>
          mk(w.start, w.end, i + 1, times > 1 ? `(${i + 1} of ${times})` : ""),
        ),
      );
    }
    case "once": {
      if (!chore.dueDate || chore.dueDate < period.start || chore.dueDate > period.end) return [];
      return [mk(period.start, chore.dueDate, 1)];
    }
  }
}

export function frequencyLabel(chore: Pick<Chore, "frequency" | "days" | "timesPerWeek" | "dueDate">): string {
  switch (chore.frequency) {
    case "daily": {
      const days = chore.days ?? [];
      if (!days.length || days.length === 7) return "Every day";
      const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      const sorted = [...days].sort();
      if (sorted.join() === "1,2,3,4,5") return "Weekdays";
      if (sorted.join() === "0,6") return "Weekends";
      return sorted.map((d) => names[d]).join(", ");
    }
    case "weekly": {
      const t = chore.timesPerWeek ?? 1;
      return t === 1 ? "Once a week" : `${t}× a week`;
    }
    case "once":
      return chore.dueDate ? `One time, by ${chore.dueDate}` : "One time";
  }
}
