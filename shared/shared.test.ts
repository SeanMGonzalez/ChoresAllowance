import { describe, expect, it } from "vitest";
import { addDays, periodFor, periodFromKey, shiftPeriod, todayIn } from "./dates.js";
import { summarize } from "./points.js";
import { occurrencesFor, weeklyWindows } from "./schedule.js";
import type { Chore } from "./types.js";

const chore = (over: Partial<Chore>): Chore => ({
  id: "c1",
  title: "Test",
  description: "",
  weight: 1,
  frequency: "daily",
  assignedTo: ["k1"],
  active: true,
  ...over,
});

describe("dates", () => {
  it("finds the week containing a date (Monday start)", () => {
    // 2026-12-03 is a Thursday
    const p = periodFor("2026-12-03", "week", 1);
    expect(p).toMatchObject({ key: "W2026-11-30", start: "2026-11-30", end: "2026-12-06" });
  });

  it("finds the week containing a date (Sunday start)", () => {
    const p = periodFor("2026-12-03", "week", 0);
    expect(p).toMatchObject({ start: "2026-11-29", end: "2026-12-05" });
  });

  it("supports a Friday-to-Thursday week (custody handover on Fridays)", () => {
    expect(periodFor("2026-12-03", "week", 5)).toMatchObject({ key: "W2026-11-27", start: "2026-11-27", end: "2026-12-03" });
    expect(periodFor("2026-12-04", "week", 5)).toMatchObject({ key: "W2026-12-04", start: "2026-12-04", end: "2026-12-10" });
    expect(shiftPeriod("W2026-12-04", -1, 5).key).toBe("W2026-11-27");
  });

  it("handles months, including leap February", () => {
    expect(periodFor("2028-02-10", "month", 1)).toMatchObject({ key: "M2028-02", start: "2028-02-01", end: "2028-02-29" });
    expect(periodFor("2026-12-31", "month", 1)).toMatchObject({ end: "2026-12-31" });
  });

  it("round-trips and shifts period keys", () => {
    expect(periodFromKey("W2026-11-30").end).toBe("2026-12-06");
    expect(periodFromKey("M2026-12").end).toBe("2026-12-31");
    expect(shiftPeriod("W2026-11-30", 1, 1).key).toBe("W2026-12-07");
    expect(shiftPeriod("M2026-12", 1, 1).key).toBe("M2027-01");
    expect(shiftPeriod("M2026-03", -1, 1).key).toBe("M2026-02");
  });

  it("crosses DST and year boundaries without drifting", () => {
    expect(addDays("2026-03-07", 2)).toBe("2026-03-09");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("computes today in the family timezone", () => {
    const now = new Date("2026-12-04T05:00:00Z"); // 9pm Dec 3 in Los Angeles
    expect(todayIn("America/Los_Angeles", now)).toBe("2026-12-03");
    expect(todayIn("Europe/Berlin", now)).toBe("2026-12-04");
  });
});

describe("schedule", () => {
  const week = periodFor("2026-12-03", "week", 1);
  const month = periodFor("2026-12-03", "month", 1);

  it("daily chores happen every day by default", () => {
    expect(occurrencesFor(chore({}), "k1", week)).toHaveLength(7);
    expect(occurrencesFor(chore({}), "k1", month)).toHaveLength(31);
  });

  it("daily chores respect selected days", () => {
    const occ = occurrencesFor(chore({ days: [1, 2, 3, 4, 5] }), "k1", week);
    expect(occ.map((o) => o.dueDate)).toEqual(["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
  });

  it("weekly chores happen once per window, 4 windows per month", () => {
    expect(occurrencesFor(chore({ frequency: "weekly" }), "k1", week)).toHaveLength(1);
    expect(occurrencesFor(chore({ frequency: "weekly" }), "k1", month)).toHaveLength(4);
    expect(weeklyWindows(month).at(-1)).toEqual({ start: "2026-12-22", end: "2026-12-31" });
    const twice = occurrencesFor(chore({ frequency: "weekly", timesPerWeek: 2 }), "k1", week);
    expect(twice.map((o) => o.label)).toEqual(["(1 of 2)", "(2 of 2)"]);
    expect(new Set(twice.map((o) => o.id)).size).toBe(2);
  });

  it("one-time chores only land in the period containing their due date", () => {
    expect(occurrencesFor(chore({ frequency: "once", dueDate: "2026-12-05" }), "k1", week)).toHaveLength(1);
    expect(occurrencesFor(chore({ frequency: "once", dueDate: "2026-12-25" }), "k1", week)).toHaveLength(0);
  });

  it("ids are stable across calls", () => {
    const a = occurrencesFor(chore({}), "k1", week).map((o) => o.id);
    const b = occurrencesFor(chore({}), "k1", week).map((o) => o.id);
    expect(a).toEqual(b);
  });
});

describe("points", () => {
  it("gives points in exact proportion to effort, ~100 total, full allowance when all approved", () => {
    const instances = [
      ...Array.from({ length: 7 }, (_, i) => ({ id: `teeth${i}`, weight: 1, status: "approved" as const })),
      { id: "room", weight: 5, status: "approved" as const },
    ];
    const s = summarize(instances, 10);
    expect(s.pointsById.teeth0).toBe(8); // k = round(100 / 12) = 8
    expect(s.pointsById.room).toBe(40); // exactly 5x
    expect(s.totalPoints).toBe(96);
    expect(s.earnedPoints).toBe(s.totalPoints);
    expect(s.earnedMoney).toBe(10);
  });

  it("pays proportionally and tracks pending and rejected", () => {
    const s = summarize(
      [
        { id: "a", weight: 1, status: "approved" },
        { id: "b", weight: 1, status: "submitted" },
        { id: "c", weight: 2, status: "rejected" },
      ],
      20,
    );
    expect(s.totalPoints).toBe(100);
    expect(s.earnedPoints).toBe(25);
    expect(s.earnedMoney).toBe(5);
    expect(s.pendingMoney).toBe(5);
    expect(s.rejectedPoints).toBe(50);
  });

  it("excused chores drop out and the rest are worth more", () => {
    const s = summarize(
      [
        { id: "a", weight: 1, status: "approved" },
        { id: "b", weight: 1, status: "excused" },
      ],
      10,
    );
    expect(s.pointsById).toEqual({ a: 100, b: 0 });
    expect(s.earnedMoney).toBe(10);
  });

  it("never gives a chore 0 points and handles empty periods", () => {
    const many = Array.from({ length: 300 }, (_, i) => ({ id: `${i}`, weight: 1, status: "todo" as const }));
    expect(summarize(many, 10).pointsById["0"]).toBe(1);
    expect(summarize(many, 10).totalPoints).toBe(300);
    expect(summarize([], 10)).toMatchObject({ totalPoints: 0, earnedMoney: 0 });
  });
});

describe("plan preview", () => {
  it("values each chore for a kid over the full period", async () => {
    const { planForKid } = await import("./plan.js");
    const week = periodFor("2026-12-03", "week", 1);
    const chores: Chore[] = [
      chore({ id: "teeth", weight: 1 }),
      chore({ id: "room", weight: 5, frequency: "weekly" }),
      chore({ id: "other", weight: 3, assignedTo: ["k2"] }),
      chore({ id: "paused", weight: 3, active: false }),
    ];
    const { values, totalPoints } = planForKid(chores, "k1", week, 12);
    expect(values.get("teeth")).toMatchObject({ timesPerPeriod: 7, pointsEach: 8, pointsTotal: 56 });
    expect(values.get("room")).toMatchObject({ timesPerPeriod: 1, pointsEach: 40 });
    expect(values.has("other")).toBe(false);
    expect(values.has("paused")).toBe(false);
    expect(totalPoints).toBe(96);
    const money = values.get("teeth")!.moneyTotal + values.get("room")!.moneyTotal;
    expect(money).toBeCloseTo(12, 1);
  });
});
