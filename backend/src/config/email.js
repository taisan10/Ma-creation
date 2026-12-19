import { env } from "./env.js";

export const EMAIL_CONFIG = {
  provider: env.emailProvider, // 'brevo' | 'console'
  brevoApiUrl: "https://api.brevo.com/v3/smtp/email",
  requestTimeoutMs: 8000,
  sender: {
    email: env.brevoSenderEmail || "noreply@macreation.in",
    name: env.brevoSenderName,
  },
  templates: {
    otp: env.brevoTemplateOtp,
    receipt: env.brevoTemplateReceipt,
    resetPassword: env.brevoTemplateResetPassword || env.brevoTemplateOtp,
  },
  adminAlertEmail: env.adminAlertEmail,
  quota: {
    alertAt: 250,
    reserveAt: 260,
    hardCap: 300,
    keyTtlSeconds: 26 * 60 * 60,
  },
  priority: {
    HIGH: 1,   // OTP, Password Reset
    MEDIUM: 2, // Payment Receipt, Refund
    LOW: 3,    // Announcements / Updates
  },
  otp: {
    hmacSecret: env.otpHmacSecret || env.jwtSecret, // Prod check enforces separate secret
    ttlSeconds: 10 * 60,
    maxAttempts: 3,
    cooldownSeconds: [60, 300], // After #1 -> 60s, After #2 -> 5m
    dailyMaxOtps: 3,
    dailyTtlSeconds: 24 * 60 * 60,
    unverifiedAccountTtlMs: 24 * 60 * 60 * 1000,
  },
};

export function getUtcDateKey(date = new Date()) {
  return date.toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
}

export function getNextUtcMidnightMs(date = new Date()) {
  return Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate() + 1,
    0, 0, 10 // +5s buffer after UTC midnight reset
  );
}

export const EMAIL_REDIS_KEYS = {
  otp: (purpose, emailHash) => `auth:${purpose}:otp:${emailHash}`,
  cooldown: (purpose, emailHash) => `auth:${purpose}:cooldown:${emailHash}`,
  daily: (purpose, emailHash) => `auth:${purpose}:daily:${emailHash}`,
  quota: (utcDate = getUtcDateKey()) => `email:quota:brevo:${utcDate}`,
  quotaAlerted: (utcDate = getUtcDateKey()) => `email:quota:alerted:${utcDate}`,
};