import { DelayedError, UnrecoverableError, Worker } from "bullmq";
import { assertProductionEnv } from "../config/env.js";
import { connectDB, disconnectDB } from "../config/db.js";
import { redis, redisConnection, redisOptions } from "../config/redis.js";
import {
  EMAIL_CONFIG,
  EMAIL_REDIS_KEYS,
  getNextUtcMidnightMs,
  getUtcDateKey,
} from "../config/email.js";
import { EMAIL_JOB_TYPES, EMAIL_QUEUE_NAME } from "../queues/email.queue.js";
import { sendEmailViaProvider } from "../services/email/brevo.provider.js";
import { EmailService } from "../services/email/email.service.js";
import { normalizeEmail } from "../services/email/otp.service.js";
import User from "../models/AUTH/User.js";
import { logger } from "../utils/logger.js";

async function isRecipientBlocked(userId, toEmail) {
  if (!userId && !toEmail) return null;
  const query = userId
    ? User.findById(userId)
    : User.findOne({ email: normalizeEmail(toEmail) });
  const user = await query.select("emailDeliveryBlocked emailBounceReason").lean();
  return user?.emailDeliveryBlocked ? user.emailBounceReason || "suppressed" : null;
}

async function reserveDailyQuota(job, token) {
  const utcDate = getUtcDateKey();
  const quotaKey = EMAIL_REDIS_KEYS.quota(utcDate);
  const { alertAt, reserveAt, hardCap, keyTtlSeconds } = EMAIL_CONFIG.quota;
  const isHigh = (job.opts?.priority ?? EMAIL_CONFIG.priority.LOW) <= EMAIL_CONFIG.priority.HIGH;

  const used = await redis.incrWithTtl(quotaKey, keyTtlSeconds);
  const shouldDefer = !isHigh && used > reserveAt; // Defer non-HIGH at 261+ or 301+

  if (shouldDefer || used > hardCap) {
    await redis.decrClamped(quotaKey);
    if (shouldDefer) {
      await job.moveToDelayed(getNextUtcMidnightMs(), token);
      throw new DelayedError();
    }
    throw new UnrecoverableError(`Daily email quota hard cap (${hardCap}) reached`);
  }

  if (used >= alertAt && job.name !== EMAIL_JOB_TYPES.ADMIN_QUOTA_ALERT) {
    const firstToday = await redis.setNx(EMAIL_REDIS_KEYS.quotaAlerted(utcDate), "1", keyTtlSeconds);
    if (firstToday) {
      EmailService.sendAdminQuotaAlert({ used, limit: hardCap, utcDate }).catch((err) => {
        logger.warn({ err: err.message }, "[Email Worker] Admin alert enqueue failed");
      });
    }
  }

  return quotaKey;
}

async function processEmailJob(job, token) {
  const { userId, toEmail } = job.data || {};

  if (job.name !== EMAIL_JOB_TYPES.ADMIN_QUOTA_ALERT) {
    const blockReason = await isRecipientBlocked(userId, toEmail);
    if (blockReason) throw new UnrecoverableError(`Skipped suppressed recipient (${blockReason})`);
  }

  const quotaKey = await reserveDailyQuota(job, token);

  try {
    const result = await sendEmailViaProvider(job.data);
    logger.info(
      { jobId: job.id, type: job.name, provider: result.provider, messageId: result.messageId },
      "[Email Worker] Dispatched",
    );
    return result;
  } catch (err) {
    if (err?.shouldRollbackQuota) await redis.decrClamped(quotaKey).catch(() => {});
    throw err;
  }
}

async function startWorker() {
  assertProductionEnv();
  await connectDB();

  const worker = new Worker(EMAIL_QUEUE_NAME, processEmailJob, {
    connection: redisOptions,
    concurrency: 3,
    limiter: { max: 10, duration: 1000 },
  });

  worker.on("failed", (job, err) => {
    logger.error({ jobId: job?.id, type: job?.name, err: err.message }, "[Email Worker] Failed");
  });

  logger.info(`[Email Worker] Listening on '${EMAIL_QUEUE_NAME}' (concurrency: 3)`);

  const shutdown = async (signal) => {
    logger.info(`[Email Worker] ${signal} received, shutting down...`);
    await Promise.race([worker.close(), new Promise((r) => setTimeout(r, 3000))]).catch(() => {});
    await Promise.allSettled([disconnectDB(), redisConnection.quit()]);
    process.exit(0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

startWorker().catch((err) => {
  logger.error({ err: err.message }, "[Email Worker] Startup failed");
  process.exit(1);
});