import mongoose from "mongoose";
// backend/src/models/User.js me schema fields me ye add karein:
const schema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minLength: 2,
      maxLength: 80,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },

    // ⚠️ ARCHITECTURAL NOTICE (OAuth & Follow-ups):
    // Phone is currently required for email/password signup and WhatsApp/call updates.
    // REMINDER FOR FUTURE OAUTH INTEGRATION (Google/GitHub Login):
    // OAuth providers DO NOT supply a phone number in standard ID tokens.
    // When adding OAuth:
    // 1. Either change `required: false` here, OR make phone required conditionally (only for local auth).
    // 2. Implement a post-OAuth "Progressive Profiling / Onboarding" screen to collect phone number before checkout.
    phone: { type: String, required: true, trim: true },

    company: { type: String, trim: true, maxLength: 120 },
    passwordHash: { type: String, required: true },
    interest: { type: String, trim: true },
    role: { type: String, enum: ["customer", "admin"], default: "customer" },

    // 👇 OWASP Level 2+ ke liye yeh 4 fields add karein:
    isActive: { type: Boolean, default: true },
    failedLoginAttempts: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },

    // Video DRM & Screen Recording Defense
    playbackLocked: { type: Boolean, default: false },
    playbackLockedAt: { type: Date, default: null },
    recordingStrikes: { type: Number, default: 0 },
    screenshotStrikes: { type: Number, default: 0 },
    // Email Verification & Bounce Suppression
    isEmailVerified: { type: Boolean, default: false, index: true },
    emailVerifiedAt: { type: Date, default: null },
    unverifiedExpiresAt: { type: Date, default: null },
    emailDeliveryBlocked: { type: Boolean, default: false },
    emailBounceReason: { type: String, default: null },
  },
  { timestamps: true },
);
 
   schema.index(
  { unverifiedExpiresAt: 1 },
  {
    name: 'idx_user_unverified_ttl',
    expireAfterSeconds: 0,
    partialFilterExpression: { isEmailVerified: false },
  }
)


export default mongoose.model("User", schema);
