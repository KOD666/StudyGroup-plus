import { describe, it, expect } from "vitest";
import { noteAge, aggregateHeat, studyWeeks, HEAT_MIN_READERS } from "@/lib/study-signals";

const now = new Date("2026-12-23T12:00:00Z"); // a Wednesday
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

describe("noteAge", () => {
  it("ages from the last review, or from upload when never reviewed", () => {
    expect(noteAge(daysAgo(40), daysAgo(1), now)).toEqual({ days: 1, stage: 0 });
    expect(noteAge(daysAgo(40), null, now)).toEqual({ days: 40, stage: 3 });
    expect(noteAge(daysAgo(5), null, now).stage).toBe(1);
    expect(noteAge(daysAgo(10), null, now).stage).toBe(2);
  });
});

describe("aggregateHeat", () => {
  const readers = (n: number, section: number) =>
    Array.from({ length: n }, (_, i) => ({ userId: `u${i}`, section }));

  it("hides everything under the minimum group size", () => {
    expect(aggregateHeat(readers(HEAT_MIN_READERS - 1, 2))).toBeNull();
  });

  it("zeroes sections read by fewer than the minimum, and returns only levels", () => {
    const heat = aggregateHeat([...readers(HEAT_MIN_READERS, 0), { userId: "u0", section: 7 }])!;
    expect(heat).toHaveLength(20);
    expect(heat[0]).toBe(3);
    expect(heat[7]).toBe(0);
  });
});

describe("studyWeeks", () => {
  it("buckets by Monday week and merges overlapping connections", () => {
    const weeks = studyWeeks(
      [
        { userId: "me", joinedAt: new Date("2026-12-21T10:00:00Z"), leftAt: new Date("2026-12-21T11:00:00Z") },
        { userId: "me", joinedAt: new Date("2026-12-21T10:30:00Z"), leftAt: new Date("2026-12-21T11:30:00Z") },
        { userId: "other", joinedAt: new Date("2026-12-22T10:00:00Z"), leftAt: new Date("2026-12-22T11:00:00Z") },
      ],
      "me",
      now,
      2
    );
    expect(weeks).toEqual([
      { weekStart: "2026-12-14", myMinutes: 0, myDays: 0, loungeDays: 0 },
      { weekStart: "2026-12-21", myMinutes: 90, myDays: 1, loungeDays: 2 },
    ]);
  });

  it("caps a connection whose leave event never arrived", () => {
    const [week] = studyWeeks(
      [{ userId: "me", joinedAt: new Date("2026-12-21T00:00:00Z"), leftAt: null }],
      "me",
      now,
      1
    );
    expect(week!.myMinutes).toBe(240);
  });
});
