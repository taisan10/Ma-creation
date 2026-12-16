import crypto from "node:crypto";
import { redis } from "../../config/redis.js";
import { EMAIL_CONFIG, EMAIL_REDIS_KEYS } from "../../config/email.js";
import { AppError } from "../../utils/AppError.js";

// Single round-trip atomic issue: checks cooldown -> daily cap -> overwrites OTP -> sets cooldown
const ISSUE_OTP_LUA = `
if ARGV[1] == "1" then
  local cd = redis.call("TTL", KEYS[2])
  if cd > 0 then return {-1, cd} end
end
local daily = redis.call("INCR", KEYS[3])
if daily == 1 or redis.call("TTL", KEYS[3]) == -1 then
  redis.call("EXPIRE", KEYS[3], tonumber(ARGV[3]))
end
if ARGV[1] == "1" and daily > tonumber(ARGV[2]) then
  redis.call("DECR", KEYS[3])
  return {-2, 0}
end
redis.call("DEL", KEYS[1])
redis.call("HSET", KEYS[1], "codeHash", ARGV[5], "userId", ARGV[6], "attempts", "0")
redis.call("EXPIRE", KEYS[1], tonumber(ARGV[4]))
if daily == 1 then redis.call("SET", KEYS[2], "1", "EX", tonumber(ARGV[7]))
elseif daily == 2 then redis.call("SET", KEYS[2], "1", "EX", tonumber(ARGV[8])) end
return {1, daily}
`;

// Single round-trip atomic verify: guards non-existent keys -> increments attempts -> auto-deletes if > max
const VERIFY_OTP_LUA = `
if redis.call("EXISTS", KEYS[1]) == 0 then return {0, -1} end
local tries = redis.call("HINCRBY", KEYS[1], "attempts", 1)
if tries > tonumber(ARGV[1]) then
  redis.call("DEL", KEYS[1])
  return {0, tries}
end
return {1, tries, redis.call("HGET", KEYS[1], "codeHash"), redis.call("HGET", KEYS[1], "userId")}
`;

export const normalizeEmail = (email) => String(email || "").toLowerCase().trim();
export const hashEmail = (email) => crypto.createHash("sha256").update(normalizeEmail(email)).digest("hex");

const hashOtp = (purpose, emailHash, otp) =>
  crypto.createHmac("sha256", EMAIL_CONFIG.otp.hmacSecret).update(`${purpose}:${emailHash}:${otp}`).digest("hex");

const getKeys = (purpose, email) => {
  const emailHash = hashEmail(email);
  return {
    emailHash,
    otpKey: EMAIL_REDIS_KEYS.otp(purpose, emailHash),
    cooldownKey: EMAIL_REDIS_KEYS.cooldown(purpose, emailHash),
    dailyKey: EMAIL_REDIS_KEYS.daily(purpose, emailHash),
  };
};

export class OtpService {
  static async issueOtp({ email, userId, purpose = "verify_email", enforceLimits = true }) {
    const { otp: cfg } = EMAIL_CONFIG;
    const { emailHash, otpKey, cooldownKey, dailyKey } = getKeys(purpose, email);
    const otp = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");

    const [status, val] = await redis.eval(
      ISSUE_OTP_LUA,
      [otpKey, cooldownKey, dailyKey],
      [
        enforceLimits ? "1" : "0",
        String(cfg.dailyMaxOtps),
        String(cfg.dailyTtlSeconds),
        String(cfg.ttlSeconds),
        hashOtp(purpose, emailHash, otp),
        String(userId),
        String(cfg.cooldownSeconds[0]),
        String(cfg.cooldownSeconds[1]),
      ],
    );

    if (status === -1) throw new AppError(`Please wait ${val} second(s) before requesting another OTP.`, 429, "OTP_COOLDOWN");
    if (status === -2) throw new AppError("Daily OTP limit reached. Please try again after 24 hours.", 429, "OTP_DAILY_LIMIT");

    return { otp, emailHash, attemptNumber: val, expiresInMinutes: Math.round(cfg.ttlSeconds / 60) };
  }

  static async rollbackIssuedOtp({ email, purpose = "verify_email" }) {
    const { otpKey, cooldownKey, dailyKey } = getKeys(purpose, email);
    await Promise.all([redis.del(otpKey, cooldownKey), redis.decrClamped(dailyKey)]);
  }

  static async verifyOtp({ email, otp, purpose = "verify_email" }) {
    const { maxAttempts } = EMAIL_CONFIG.otp;
    const { emailHash, otpKey, cooldownKey } = getKeys(purpose, email);

    const [ok, tries, storedHash, userId] = await redis.eval(VERIFY_OTP_LUA, [otpKey], [String(maxAttempts)]);

        const maxAttemptsErr = () =>
      new AppError("Maximum OTP attempts exceeded. Please request a new OTP.", 400, "OTP_MAX_ATTEMPTS");

    if (ok === 0) {
      if (tries === -1) throw new AppError("OTP has expired or was not requested. Please request a new one.", 400, "OTP_EXPIRED");
      throw maxAttemptsErr();
    }

    const a = Buffer.from(String(storedHash || ""), "utf8");
    const b = Buffer.from(hashOtp(purpose, emailHash, String(otp || "").trim()), "utf8");
    const match = a.length === b.length && crypto.timingSafeEqual(a, b);

    if (!match) {
      if (tries >= maxAttempts) {
        await redis.del(otpKey);
        throw maxAttemptsErr();
      }
      throw new AppError(`Invalid OTP. ${maxAttempts - tries} attempt(s) remaining.`, 400, "INVALID_OTP");
    }

    await redis.del(otpKey, cooldownKey);
    return { verified: true, userId, emailHash };
  }
} 