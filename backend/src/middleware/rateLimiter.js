import rateLimit, { ipKeyGenerator } from "express-rate-limit";

const HLS_SEGMENT_PATH_RE = /^\/api\/videos\/[^/]+\/hls\/([^/]+)$/;

/**
 * 1. Global DDoS / Traffic Limiter (Used in app.js)
 * Protects entire API against volumetric floods (1200 req / 15m in prod).
 * Excludes Swagger docs, public SSE events, Razorpay webhook, healthcheck, and valid HLS chunks.
 */
export const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1200,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip: (req) => {
    if (
      req.path === "/api/health" ||
      req.path === "/api/public/events" ||
      req.path.startsWith("/api-docs") ||
      req.path === "/api/payments/webhook" ||
      req.path === "/api/webhooks/brevo"
    ) {
      return true;
    }
    const match = HLS_SEGMENT_PATH_RE.exec(req.path);
    return Boolean(match && match[1] !== "manifest.m3u8" && req.query?.st);
  },
});

/**
 * Factory helper for targeted action limiters
 */
function createActionLimiter(max, message, options = {}) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      success: false,
      error: {
        code: "TOO_MANY_REQUESTS",
        message,
      },
    },
    ...options,
  });
}

/**
 * 2. Auth Limiter 
 * Protects Argon2id CPU computation from brute-force & credential stuffing.
 */
// production mai deploy se pahle ise 150 se 5 krna h reminder dilana ok
export const authLimiter = createActionLimiter(
  150,
  "Too many authentication attempts. Please try again after 15 minutes.",
);

/**
 * 3. Leads Limiter (Demo Contact Form - 10 submissions / 15m)
 * Prevents spam lead submissions.
 */
export const leadLimiter = createActionLimiter(
  10,
  "Too many demo requests submitted. Please try again after 15 minutes.",
);

/**
 * 4. Refund Limiter (Student Refund Ticket - 5 requests / 15m)
 * Prevents malicious ticket flooding.
 */
export const refundLimiter = createActionLimiter(
  5,
  "Too many refund requests submitted from this IP. Please try again after 15 minutes.",
);

/**
 * 5. Authenticated HLS Segment Limiter (1500 req / 15m per User ID)
 * Supports 3-hour lecture streaming & shared WiFi without IP collisions.
 */
export const hlsSegmentLimiter = createActionLimiter(
  1500,
  "Too many video stream requests. Please slow down playback.",
  {
    keyGenerator: (req) =>
      req.streamAuth?.sub
        ? `user:${req.streamAuth.sub}`
        : ipKeyGenerator(req.ip),
  },
);

export const otpVerifyLimiter = createActionLimiter(
  30,
  "Too many verification attempts from this network. Please try again shortly.",
);

export const otpResendLimiter = createActionLimiter(
  20,
  "Too many OTP requests from this network. Please wait before trying again.",
);
