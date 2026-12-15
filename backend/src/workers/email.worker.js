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
import User from "../models/AUTH/User.js";
import { logger } from "../utils/logger.js";


