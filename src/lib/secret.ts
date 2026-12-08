import { createHmac, timingSafeEqual } from "node:crypto";

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function bearerOk(request: Request, secret: string | undefined): boolean {
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  const prefix = "Bearer ";
  if (!header.startsWith(prefix)) return false;
  return safeEqual(header.slice(prefix.length), secret);
}

const OWNER_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14;

export function signOwnerSession(secret: string, now = Date.now()): string {
  const exp = now + OWNER_SESSION_TTL_MS;
  const payload = `v1.${exp}`;
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyOwnerSession(token: string, secret: string, now = Date.now()): boolean {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [version, expText, sig] = parts;
  if (version !== "v1" || !expText || !sig) return false;
  const payload = `${version}.${expText}`;
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  if (!safeEqual(sig, expected)) return false;
  const exp = Number(expText);
  return Number.isFinite(exp) && exp >= now;
}
