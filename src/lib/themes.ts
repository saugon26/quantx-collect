export const THEME_TAGS = [
  "pricing_clarity",
  "communication",
  "wait_time",
  "workmanship",
] as const;

export type ThemeTag = (typeof THEME_TAGS)[number];

export const THEME_LABELS: Record<ThemeTag, string> = {
  pricing_clarity: "Pricing clarity",
  communication: "Communication",
  wait_time: "Wait time",
  workmanship: "Workmanship",
};

export function isThemeTag(value: string): value is ThemeTag {
  return (THEME_TAGS as readonly string[]).includes(value);
}
