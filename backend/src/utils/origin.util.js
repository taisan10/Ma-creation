import { env } from "../config/env.js";

// Production me NODE_ENV==="production" par devOrigins load hi nahi hota,
// aur agar aap devOrigins.util.js delete bhi kar dein to .catch(() => null) crash hone nahi deta.
const devOriginsMod =
  process.env.NODE_ENV !== "production"
    ? await import("./devOrigins.util.js").catch(() => null)
    : null;

function buildAllowedOriginSet() {
  const rawList = [
    env.clientUrl,
    ...(process.env.ALLOWED_ORIGINS || "").split(","),
  ];
  const set = new Set();
  for (const item of rawList) {
    const trimmed = String(item || "").trim();
    if (!trimmed) continue;
    try {
      set.add(new URL(trimmed).origin);
    } catch {
      // Ignore malformed env entry
    }
  }
  return set;
}

const allowedOrigins = buildAllowedOriginSet();

export function isAllowedOrigin(rawOriginOrReferer) {
  if (!rawOriginOrReferer) return true;
  let parsed;
  try {
    parsed = new URL(rawOriginOrReferer);
  } catch {
    return false;
  }
  if (parsed.origin === "null") return false; // Blocks file:// or null origin bypasses
  if (allowedOrigins.has(parsed.origin)) return true;
  return Boolean(devOriginsMod?.isDevOriginAllowed?.(parsed));
}