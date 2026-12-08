import { describe, expect, test } from "vitest";
import { quietHoursStatus, zonedTimeToUtc } from "../src/lib/quiet-hours";

describe("quiet hours", () => {
  test("converts shop-local times to UTC in winter and summer", () => {
    expect(
      zonedTimeToUtc({ year: 2026, month: 1, day: 15, hour: 8, minute: 0 }, "America/Chicago").toISOString(),
    ).toBe("2026-01-15T14:00:00.000Z");
    expect(
      zonedTimeToUtc({ year: 2026, month: 7, day: 15, hour: 8, minute: 0 }, "America/Chicago").toISOString(),
    ).toBe("2026-07-15T13:00:00.000Z");
  });

  test("defers an overnight window to the next morning", () => {
    const status = quietHoursStatus(new Date("2026-06-16T03:30:00.000Z"), {
      start: "21:00",
      end: "08:00",
      timeZone: "America/Chicago",
    });
    expect(status.inQuietHours).toBe(true);
    if (status.inQuietHours) {
      expect(status.resumeAt.toISOString()).toBe("2026-06-16T13:00:00.000Z");
    }
  });

  test("defers an early-morning quiet hour to the same local morning", () => {
    const status = quietHoursStatus(new Date("2026-06-16T11:00:00.000Z"), {
      start: "21:00:00",
      end: "08:00:00",
      timeZone: "America/Chicago",
    });
    expect(status.inQuietHours).toBe(true);
    if (status.inQuietHours) {
      expect(status.resumeAt.toISOString()).toBe("2026-06-16T13:00:00.000Z");
    }
  });

  test("allows a send in the middle of the day", () => {
    const status = quietHoursStatus(new Date("2026-06-15T18:00:00.000Z"), {
      start: "21:00:00",
      end: "08:00:00",
      timeZone: "America/Chicago",
    });
    expect(status).toEqual({ inQuietHours: false });
  });

  test("supports a same-day quiet window", () => {
    const status = quietHoursStatus(new Date("2026-06-15T17:30:00.000Z"), {
      start: "12:00",
      end: "13:00",
      timeZone: "America/Chicago",
    });
    expect(status.inQuietHours).toBe(true);
    if (status.inQuietHours) {
      expect(status.resumeAt.toISOString()).toBe("2026-06-15T18:00:00.000Z");
    }
  });
});
