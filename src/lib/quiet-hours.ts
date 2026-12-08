export type ClockParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

export type QuietHours = {
  start: string;
  end: string;
  timeZone: string;
};

export function assertTimeZone(timeZone: string): void {
  try {
    Intl.DateTimeFormat("en-US", { timeZone }).format(0);
  } catch {
    throw new Error(`Unknown timezone: ${timeZone}`);
  }
}

export function parseClock(value: string): number {
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) throw new Error(`Invalid time: ${value}`);
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = Number(match[3] ?? "0");
  if (hour > 23 || minute > 59 || second > 59) throw new Error(`Invalid time: ${value}`);
  return hour * 60 + minute;
}

export function formatClockLabel(value: string): string {
  const total = parseClock(value);
  const hour24 = Math.floor(total / 60);
  const minute = total % 60;
  const suffix = hour24 >= 12 ? "pm" : "am";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  if (minute === 0) return `${hour12}${suffix}`;
  return `${hour12}:${String(minute).padStart(2, "0")}${suffix}`;
}

export function localParts(instant: Date, timeZone: string): ClockParts {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(instant).map((part) => [part.type, part.value]),
  );
  let hour = Number(parts.hour);
  let day = Number(parts.day);
  let month = Number(parts.month);
  let year = Number(parts.year);
  if (hour === 24) hour = 0;
  return {
    year,
    month,
    day,
    hour,
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

function offsetMs(instant: Date, timeZone: string): number {
  const parts = localParts(instant, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - instant.getTime();
}

export function zonedTimeToUtc(
  local: { year: number; month: number; day: number; hour: number; minute: number },
  timeZone: string,
): Date {
  const guess = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, 0);
  const first = guess - offsetMs(new Date(guess), timeZone);
  const second = guess - offsetMs(new Date(first), timeZone);
  return new Date(second);
}

function addCalendarDays(
  parts: { year: number; month: number; day: number },
  days: number,
): { year: number; month: number; day: number } {
  const shifted = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

export type QuietHoursStatus =
  | { inQuietHours: false }
  | { inQuietHours: true; resumeAt: Date };

/**
 * Quiet hours may cross midnight (21:00–08:00). The end minute is outside
 * the window, so 08:00 is a legal send time.
 */
export function quietHoursStatus(now: Date, quiet: QuietHours): QuietHoursStatus {
  assertTimeZone(quiet.timeZone);
  const start = parseClock(quiet.start);
  const end = parseClock(quiet.end);
  if (start === end) throw new Error("Quiet hours start and end must differ");

  const local = localParts(now, quiet.timeZone);
  const minutes = local.hour * 60 + local.minute;
  const overnight = start > end;
  const inQuietHours = overnight
    ? minutes >= start || minutes < end
    : minutes >= start && minutes < end;
  if (!inQuietHours) return { inQuietHours: false };

  const resumeDay =
    overnight && minutes >= start
      ? addCalendarDays(local, 1)
      : { year: local.year, month: local.month, day: local.day };
  const resumeAt = zonedTimeToUtc(
    {
      ...resumeDay,
      hour: Math.floor(end / 60),
      minute: end % 60,
    },
    quiet.timeZone,
  );
  if (resumeAt.getTime() <= now.getTime()) {
    throw new Error("Quiet hours resume time is not in the future");
  }
  return { inQuietHours: true, resumeAt };
}
