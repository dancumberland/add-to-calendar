import { createHash, timingSafeEqual } from "node:crypto";

export function configured(value) {
  return typeof value === "string" && value.trim().length > 0 && value.trim() === value &&
    !/^(undefined|null|change-this-secret|your-secure-secret-here)$/i.test(value);
}

export function matches(candidate, expected) {
  if (!configured(expected) || !configured(candidate)) return false;
  const digest = value => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(candidate), digest(expected));
}

// Cron credentials never authorize manual POSTs or backfills.
export function hasCronAuth(req) {
  const key = process.env.CRON_SECRET;
  return configured(key) && matches(req.headers?.authorization, `Bearer ${key}`);
}

export function httpsEndpoint(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash) return url;
  } catch {
    // A missing or malformed endpoint is disabled.
  }
  return null;
}
