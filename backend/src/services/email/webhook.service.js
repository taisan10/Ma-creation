import crypto from "node:crypto";
import { env } from "../../config/env.js";
import User from "../../models/AUTH/User.js";
import { normalizeEmail } from "./otp.service.js";
import { AppError } from "../../utils/AppError.js";

const SUPPRESSION_EVENTS = new Set(["hard_bounce", "invalid_email", "blocked", "spam"]);

function verifySecret(providedSecret = "") {
  const expected = env.brevoWebhookSecret;
  if (!expected) throw new AppError("Webhook secret not configured", 503, "WEBHOOK_NOT_CONFIGURED");

  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(String(providedSecret), "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new AppError("Invalid webhook secret", 401, "UNAUTHORIZED");
  }
}

export class WebhookService {
  static async handleBrevoEvents(providedSecret, payload) {
    verifySecret(providedSecret);

    const events = Array.isArray(payload) ? payload : [payload];
    const ops = [];

    for (const evt of events) {
      const eventType = String(evt?.event || "").toLowerCase();
      const email = normalizeEmail(evt?.email);
      if (!email || !SUPPRESSION_EVENTS.has(eventType)) continue;

      ops.push({
        updateOne: {
          filter: { email },
          update: { $set: { emailDeliveryBlocked: true, emailBounceReason: eventType } },
        },
      });
    }

    if (ops.length) await User.bulkWrite(ops, { ordered: false });
    return ops.length;
  }
}