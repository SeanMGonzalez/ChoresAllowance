// "What is each chore worth?" preview for parents, computed from chore definitions
// over a full period (independent of what has been generated so far).

import type { PeriodRange } from "./dates.js";
import { roundMoney, summarize } from "./points.js";
import { occurrencesFor } from "./schedule.js";
import type { Chore } from "./types.js";

export interface ChoreValue {
  choreId: string;
  timesPerPeriod: number;
  pointsEach: number;
  pointsTotal: number;
  moneyEach: number;
  moneyTotal: number;
  /** Share of the allowance this chore represents, 0..1. */
  share: number;
}

export function planForKid(
  chores: Chore[],
  kidId: string,
  period: PeriodRange,
  allowance: number,
  targetPoints = 100,
): { values: Map<string, ChoreValue>; totalPoints: number } {
  const occ = chores
    .filter((c) => c.active && c.assignedTo.includes(kidId))
    .flatMap((c) => occurrencesFor(c, kidId, period).map((o) => ({ id: o.id, choreId: c.id, weight: c.weight, status: "todo" as const })));
  const s = summarize(occ, allowance, targetPoints);

  const values = new Map<string, ChoreValue>();
  for (const o of occ) {
    const pts = s.pointsById[o.id];
    const v = values.get(o.choreId) ?? { choreId: o.choreId, timesPerPeriod: 0, pointsEach: pts, pointsTotal: 0, moneyEach: 0, moneyTotal: 0, share: 0 };
    v.timesPerPeriod++;
    v.pointsTotal += pts;
    values.set(o.choreId, v);
  }
  for (const v of values.values()) {
    v.moneyEach = roundMoney(v.pointsEach * s.pointValue);
    v.moneyTotal = roundMoney(v.pointsTotal * s.pointValue);
    v.share = s.totalPoints ? v.pointsTotal / s.totalPoints : 0;
  }
  return { values, totalPoints: s.totalPoints };
}
