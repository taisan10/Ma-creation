import { Queue } from "bullmq";
import { redisOptions } from "../config/redis.js";
import { logger } from "../utils/logger.js";

export const EMAIL_QUEUE_NAME = "email-delivery-queue";

export const EMAIL_JOB_TYPES = {
  OTP: "send-otp",
  PAYMENT_RECEIPT: "send-payment-receipt",
  ADMIN_QUOTA_ALERT: "send-admin-quota-alert",
  TEMPLATE: "send-template",
};

export const emailQueue = new Queue(EMAIL_QUEUE_NAME, {
  connection: redisOptions,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: "exponential",
      delay: 5000,
    },
    removeOnComplete: true,
    removeOnFail: { count: 50, age: 3600 },
  },
});

emailQueue.on("error", (err) => {
  logger.error({ err: err.message }, "[BullMQ Email Queue Error]");
});

/**
 * Enqueue an email job safely.
 * Note: BullMQ v6 forbids ':' in custom jobId, so always use '-' separators.
 */
export async function enqueueEmailJob({ name, data, priority, jobId }) {
  if (jobId) {
    try {
      const existing = await emailQueue.getJob(jobId);
      if (existing && (await existing.isFailed())) {
        await existing.remove();
      }
    } catch (err) {
      logger.warn({ jobId, err: err.message }, "[Email Queue] Failed stale-job cleanup");
    }
  }

  return await emailQueue.add(name, data, {
    priority,
    ...(jobId ? { jobId } : {}),
  });
}