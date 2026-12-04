// Points are never set by hand. A parent sets an allowance and gives each chore an
// effort weight (1-10). Each chore is worth weight × k points, where k is picked so
// the period adds up to roughly the target (default 100) points. Using a whole-number
// k keeps the proportions exact (an effort-5 chore is always worth exactly 5× an
// effort-1 chore) at the cost of the total being "about 100" rather than exactly 100.
// The money earned is always (approved points / total points) × allowance, so a kid
// who does everything earns exactly the allowance however many chores there are.

import type { InstanceStatus } from "./types.js";

export interface PointsInput {
  id: string;
  weight: number;
  status: InstanceStatus;
}

export interface PointsSummary {
  /** Points per instance id (excused instances get 0). */
  pointsById: Record<string, number>;
  totalPoints: number;
  earnedPoints: number;
  pendingPoints: number;
  rejectedPoints: number;
  allowance: number;
  earnedMoney: number;
  pendingMoney: number;
  /** Money value of one point. */
  pointValue: number;
}

/** Points per unit of effort for a period with this much total effort. */
export function pointsPerWeight(totalWeight: number, targetPoints: number): number {
  if (totalWeight <= 0) return 0;
  return Math.max(1, Math.round(targetPoints / totalWeight));
}

export function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

export function summarize(
  instances: PointsInput[],
  allowance: number,
  targetPoints = 100,
): PointsSummary {
  const counted = instances.filter((i) => i.status !== "excused");
  const totalWeight = counted.reduce((s, i) => s + Math.max(0, i.weight), 0);
  const k = pointsPerWeight(totalWeight, targetPoints);

  const pointsById: Record<string, number> = {};
  let totalPoints = 0;
  let earnedPoints = 0;
  let pendingPoints = 0;
  let rejectedPoints = 0;

  for (const inst of instances) {
    const pts = inst.status === "excused" ? 0 : Math.round(Math.max(0, inst.weight) * k);
    pointsById[inst.id] = pts;
    totalPoints += pts;
    if (inst.status === "approved") earnedPoints += pts;
    if (inst.status === "submitted") pendingPoints += pts;
    if (inst.status === "rejected") rejectedPoints += pts;
  }

  const pointValue = totalPoints > 0 ? allowance / totalPoints : 0;
  return {
    pointsById,
    totalPoints,
    earnedPoints,
    pendingPoints,
    rejectedPoints,
    allowance,
    earnedMoney: roundMoney(earnedPoints * pointValue),
    pendingMoney: roundMoney(pendingPoints * pointValue),
    pointValue,
  };
}

export function formatMoney(n: number, currency = "USD"): string {
  return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(n);
}
