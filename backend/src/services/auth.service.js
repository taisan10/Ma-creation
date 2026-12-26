import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import User from "../models/AUTH/User.js";
import RefreshToken from "../models/AUTH/RefreshToken.js";
import AccessTokenSession from "../models/AUTH/AccessTokenSession.js";
import PlaybackSession from "../models/LMS/PlaybackSession.js";
import {
  hashPassword,
  verifyPassword,
  DUMMY_ARGON2_HASH,
} from "../utils/password.util.js";
import {
  generateRefreshToken,
  hashToken,
  parseDurationToMs,
} from "../utils/token.util.js";
import { AppError } from "../utils/AppError.js";
import { env } from "../config/env.js";

import { EMAIL_CONFIG } from "../config/email.js";
import { EmailService } from "./email/email.service.js";
import { normalizeEmail, OtpService } from "./email/otp.service.js";

async function dispatchVerificationOtp(user, preIssued = null, purpose = "verify_email") {
  const issued = preIssued || await OtpService.issueOtp({
    email: user.email,
    userId: user._id,
    purpose,
  });
  try {
    await EmailService.sendOtpEmail({
      userId: user._id,
      email: user.email,
      name: user.name,
      purpose,
      ...issued,
    });
  } catch (err) {
    await OtpService.rollbackIssuedOtp({ email: user.email, purpose }).catch(() => {});
    throw err;
  }
  return issued.expiresInMinutes;
}

// Exponential backoff configuration for failed attempts
const LOCKOUT_TIERS = [
  [15, 4 * 60 * 60 * 1000], // 15+ failures -> 4 hours lock
  [10, 60 * 60 * 1000], // 10+ failures -> 1 hour lock
  [5, 15 * 60 * 1000], // 5+ failures -> 15 minutes lock
];

function getLockoutDuration(failures) {
  for (const [threshold, duration] of LOCKOUT_TIERS) {
    if (failures >= threshold) return duration;
  }
  return 15 * 60 * 1000;
}

export class AuthService {
  /**
   * Validate user credentials with OWASP Anti-Timing Attack and Account Lockout protections.
   * Uniform error message is always returned to prevent user enumeration.
   */
  static async validateCredentials(email, password) {
    const normalizedEmail = normalizeEmail(email);
    const user = await User.findOne({ email: normalizedEmail }).select(
      "+passwordHash",
    );

    // Timing Attack Mitigation: If user does not exist, still verify against dummy hash
    if (!user) {
      await verifyPassword(DUMMY_ARGON2_HASH, password).catch(() => {});
      throw new Error("Invalid email or password");
    }

       // 1. Check lockout silently without leaking account existence
    const isLocked = user.lockedUntil && user.lockedUntil > new Date();
    if (isLocked || !user.isActive) {
      await verifyPassword(DUMMY_ARGON2_HASH, password).catch(() => {});
      throw new Error("Invalid email or password");
    }
    

    // Verify password with Argon2id
    const isValid = await verifyPassword(user.passwordHash, password);
    if (!isValid) {
      user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
      if (user.failedLoginAttempts >= 5) {
        user.lockedUntil = new Date(
          Date.now() + getLockoutDuration(user.failedLoginAttempts),
        );
      }
      await user.save();
      throw new Error("Invalid email or password");
    }

    // Successful login: reset failed attempts & update lastLoginAt
        if (user.failedLoginAttempts > 0 || user.lockedUntil) {
      await User.updateOne(
        { _id: user._id },
        { $set: { failedLoginAttempts: 0, lockedUntil: null } },
      );
    }
    return user;
  }

  /**
   * Issue short-lived Access Token (JWT) & high-entropy Refresh Token
   */
  static async issueTokens(user, context = {}) {
    const jwtSecret = env.jwtSecret;
    if (!jwtSecret) {
      throw new Error(
        "[SECURITY FATAL] JWT_SECRET is missing in environment variables!",
      );
    }
    const accessExpiry = env.jwtAccessExpiry || "15m";
    const refreshExpiry = env.jwtRefreshExpiry || "12h";
    const jti = randomUUID();
    const sessionId = context.sessionId || randomUUID();

    // 1. Sign short-lived Access Token with JTI and SessionID
    const accessToken = jwt.sign(
      {
        sub: user._id.toString(),
        email: user.email,
        role: user.role,
        jti,
        sessionId,
      },
      jwtSecret,
      { expiresIn: accessExpiry },
    );

    // Save AccessTokenSession for instant revocation check
    const accessExpiryMs = parseDurationToMs(accessExpiry, 15 * 60 * 1000);
    await AccessTokenSession.create({
      jti,
      userId: user._id,
      sessionId,
      expiresAt: new Date(Date.now() + accessExpiryMs),
    });

    // 2. Generate cryptographically strong 512-bit Refresh Token
    const rawRefreshToken = generateRefreshToken();
    const tokenHash = hashToken(rawRefreshToken);
    const refreshExpiryMs = parseDurationToMs(
      refreshExpiry,
      7 * 24 * 60 * 60 * 1000,
    );

    await RefreshToken.create({
      userId: user._id,
      tokenHash,
      sessionId,
      platform: context.platform || "WEB",
      deviceLabel: context.deviceLabel || "Browser Session",
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
      expiresAt: new Date(Date.now() + refreshExpiryMs),
    });

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      sessionId,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        company: user.company,
        role: user.role,
      },
    };
  }

  /**
   * Refresh Token Rotation (RTR):
   * Each refresh token can only be used once. If a reused token is detected,
   * all sessions for that family are revoked immediately (Automatic Breach Containment).
   */
  static async refreshTokens(rawRefreshToken, context = {}) {
    if (!rawRefreshToken) {
      throw new Error("Refresh token is required");
    }

    const tokenHash = hashToken(rawRefreshToken);
    const existingToken = await RefreshToken.findOne({ tokenHash });

    // Breach Detection: If token is not found or already revoked, potential token reuse attempt
    if (!existingToken) {
      throw new Error("Invalid or expired refresh token");
    }

    if (existingToken.isRevoked) {
      if (existingToken.revokedReason === "REPLACED_SESSION") {
        throw new AppError(
          "Your account has been logged in from another device. Please log in again.",
          401,
          "SESSION_REPLACED",
        );
      }
      // Automatic Breach Containment: Invalidate all sessions of this user
      await RefreshToken.updateMany(
        { userId: existingToken.userId, sessionId: existingToken.sessionId },
        {
          $set: {
            isRevoked: true,
            revokedReason: "POSSIBLE_TOKEN_THEFT_DETECTED",
          },
        },
      );

      await AccessTokenSession.deleteMany({
        userId: existingToken.userId,
        sessionId: existingToken.sessionId,
      });
      await PlaybackSession.deleteMany({ user: existingToken.userId });
      throw new Error(
        "Token reuse detected. All sessions terminated for security.",
      );
    }

    if (existingToken.expiresAt <= new Date()) {
      throw new Error("Refresh token has expired");
    }

    const user = await User.findById(existingToken.userId);
    if (
  !user ||
  !user.isActive ||
  !user.isEmailVerified ||
  (user.lockedUntil && user.lockedUntil > new Date())
) {
  throw new Error("User account is inactive, locked, or unverified");
}

    // Invalidate old refresh token (One-Time Use)
    existingToken.isRevoked = true;
    existingToken.revokedReason = "TOKEN_ROTATION";
    existingToken.revokedAt = new Date();
    await existingToken.save();

    // Clear old access token session
    await AccessTokenSession.deleteMany({
      userId: user._id,
      sessionId: existingToken.sessionId,
    });

    // Issue new pair with the same sessionId
    return await this.issueTokens(user, {
      ...context,
      sessionId: existingToken.sessionId,
      platform: existingToken.platform,
    });
  }

  /**
   * Logout current session: revokes refresh token and deletes access token session
   */
  static async logout(userId, rawRefreshToken, jti) {
    if (rawRefreshToken) {
      const tokenHash = hashToken(rawRefreshToken);
      await RefreshToken.updateOne(
        { tokenHash, userId },
        {
          $set: {
            isRevoked: true,
            revokedReason: "USER_LOGOUT",
            revokedAt: new Date(),
          },
        },
      );
    }

    if (jti) {
      await AccessTokenSession.deleteOne({ jti, userId });
      await PlaybackSession.deleteMany({ user: userId });
    }
  }

  /**
   * Terminate all active sessions across all devices (e.g. after password change)
   */
  static async logoutAll(userId) {
    await RefreshToken.updateMany(
      { userId, isRevoked: false },
      {
        $set: {
          isRevoked: true,
          revokedReason: "LOGOUT_ALL",
          revokedAt: new Date(),
        },
      },
    );
    await AccessTokenSession.deleteMany({ userId });
    await PlaybackSession.deleteMany({ user: userId });
  }

  /**
   * Enforce Single Device Login: Revoke all existing sessions for this user on other devices.
   */
  static async terminatePreviousSessions(userId, reason = "REPLACED_SESSION") {
    await RefreshToken.updateMany(
      { userId, isRevoked: false },
      {
        $set: { isRevoked: true, revokedReason: reason, revokedAt: new Date() },
      },
    );
    await AccessTokenSession.deleteMany({ userId });
    await PlaybackSession.deleteMany({ user: userId });
  }

  /**
   * Secure Password Change:
   * Verifies old password, applies Argon2id to new password, and revokes all active sessions.
   */
  static async changePassword(userId, currentPassword, newPassword) {
    const user = await User.findById(userId).select("+passwordHash");
    if (!user) throw new Error("User not found");

    const isValid = await verifyPassword(user.passwordHash, currentPassword);
    if (!isValid) throw new Error("Current password is incorrect");

    user.passwordHash = await hashPassword(newPassword);
    await user.save();

    // Revoke all sessions across all devices
    await this.logoutAll(userId);
  }

  /**
   * Complete Registration Flow:
   * Validates duplicate email, hashes password with Argon2id, issues tokens.
   */
    static async registerUser(data) {
    const normalizedEmail = normalizeEmail(data.email);
    const existing = await User.findOne({ email: normalizedEmail })
      .select("_id isEmailVerified role")
      .lean();

    if (existing && (existing.isEmailVerified || existing.role === "admin")) {
      throw new AppError("An account with this email already exists", 409, "CONFLICT");
    }

    const passwordHash = await hashPassword(data.password);
    const unverifiedExpiresAt = new Date(Date.now() + EMAIL_CONFIG.otp.unverifiedAccountTtlMs);
    const profileFields = {
      name: data.name,
      email: normalizedEmail,
      phone: data.phone,
      company: data.company,
      interest: data.interest,
      passwordHash,
      isEmailVerified: false,
      emailVerifiedAt: null,
      unverifiedExpiresAt,
    };

    let user;
    if (existing) {
      // Check OTP cooldown/daily cap BEFORE overwriting unverified account details
      const issued = await OtpService.issueOtp({
        email: normalizedEmail,
        userId: existing._id,
        purpose: "verify_email",
      });
      user = await User.findOneAndUpdate(
        { _id: existing._id, isEmailVerified: false },
        { $set: profileFields },
        { new: true },
      );
      if (!user) {
        await OtpService.rollbackIssuedOtp({ email: normalizedEmail, purpose: "verify_email" }).catch(() => {});
        throw new AppError("An account with this email already exists", 409, "CONFLICT");
      }
     const expiresInMinutes = await dispatchVerificationOtp(user, issued);
return { requiresVerification: true, email: user.email, expiresInMinutes };
    }

    user = await User.create(profileFields);
    const expiresInMinutes = await dispatchVerificationOtp(user);
    return { requiresVerification: true, email: user.email, expiresInMinutes };
  }

  static async verifyEmail(email, otp) {
    const normalizedEmail = normalizeEmail(email);
    const { userId } = await OtpService.verifyOtp({ email: normalizedEmail, otp, purpose: "verify_email" });

    const user = await User.findOneAndUpdate(
      { _id: userId, email: normalizedEmail },
      { $set: { isEmailVerified: true, emailVerifiedAt: new Date() }, $unset: { unverifiedExpiresAt: 1 } },
      { new: true },
    ).select("_id email isEmailVerified");

    if (!user) {
      throw new AppError("Account expired or not found. Please register again.", 404, "NOT_FOUND");
    }
    return { verified: true, email: user.email };
  }

  static async resendVerification(email) {
    const normalizedEmail = normalizeEmail(email);
    const user = await User.findOne({ email: normalizedEmail })
      .select("_id name email isEmailVerified isActive emailDeliveryBlocked")
      .lean();

    // Anti-enumeration: silent success for unknown, active-verified, or suppressed accounts
    if (!user || user.isEmailVerified || !user.isActive || user.emailDeliveryBlocked) {
      return { sent: true };
    }

     try {
      await dispatchVerificationOtp(user);
    } catch (err) {
      if (err?.code === "OTP_COOLDOWN" || err?.code === "OTP_DAILY_LIMIT") {
        return { sent: true };
      }
      throw err;
    }
    return { sent: true };
  }

  static async forgotPassword(email) {
  const normalizedEmail = normalizeEmail(email);
  const user = await User.findOne({ email: normalizedEmail })
    .select("_id name email isEmailVerified isActive emailDeliveryBlocked")
    .lean();

  // Anti-enumeration: silent success for unknown, unverified, inactive, or bounced accounts
  if (!user || !user.isEmailVerified || !user.isActive || user.emailDeliveryBlocked) {
    return { sent: true };
  }

  try {
      await dispatchVerificationOtp(user, null, "reset_password");
    } catch (err) {
      if (err?.code === "OTP_COOLDOWN" || err?.code === "OTP_DAILY_LIMIT") {
        return { sent: true };
      }
      throw err;
    }
    return { sent: true };
  }
  
static async resetPassword(email, otp, newPassword) {
  const normalizedEmail = normalizeEmail(email);
  const { userId } = await OtpService.verifyOtp({
    email: normalizedEmail,
    otp,
    purpose: "reset_password",
  });

  const user = await User.findOne({ _id: userId, email: normalizedEmail }).select("+passwordHash");
  if (!user || !user.isActive || !user.isEmailVerified) {
    throw new AppError("Account is inactive or unavailable.", 400, "BAD_REQUEST");
  }

  user.passwordHash = await hashPassword(newPassword);
  user.failedLoginAttempts = 0;
  user.lockedUntil = null;
  await user.save();

  await this.logoutAll(user._id);
  return { reset: true, email: user.email };
}

  static async loginUser(email, password, context = {}) {
    let user;
    try {
      user = await this.validateCredentials(email, password);
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(err.message || "Invalid email or password", 401, "INVALID_CREDENTIALS");
    }

    if (!user.isEmailVerified) {
      throw new AppError("Please verify your email address before logging in.", 403, "EMAIL_NOT_VERIFIED");
    }

    await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });

    if (user.role === "customer") {
      await this.terminatePreviousSessions(user._id, "REPLACED_SESSION");
    }

    return await this.issueTokens(user, context);
  }

  /**
   * Fetch user profile excluding password hash
   */
  static async getProfile(userId) {
    const user = await User.findById(userId).select("-passwordHash");
    if (!user) {
      throw new AppError("User not found", 404, "NOT_FOUND");
    }
    return user;
  }
}
