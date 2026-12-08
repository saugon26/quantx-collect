const E164 = /^\+[1-9]\d{7,14}$/;

export function isE164(value: string): boolean {
  return E164.test(value);
}

/**
 * Accept an already-valid E.164 number, or a US 10-digit / 11-digit number.
 * Shop staff type phones as (555) 555-0123 more often than +15555550123.
 */
export function normalizeUsPhone(input: string): string | null {
  const trimmed = input.trim();
  if (isE164(trimmed)) return trimmed;
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}
