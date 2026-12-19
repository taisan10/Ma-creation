import * as Sentry from "@sentry/node";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env, assertProductionEnv } from "./config/env.js";
import authRoutes from "./routes/auth.js";
import leadRoutes from "./routes/leads.js";
import catalogRoutes from "./routes/catalog.js";
import paymentRoutes from "./routes/payments.js";
import adminRoutes from "./routes/admin.js";
import publicRoutes from "./routes/public.js";
import { publicBooksRouter, adminBooksRouter } from "./routes/books.js";
import adminLmsRoutes from "./routes/adminLms.js";
import courseRoutes from "./routes/courses.js";
import videoRoutes from "./routes/videos.js";
import swaggerRouter from "./routes/swagger.js";
import webhookRoutes from "./routes/webhooks.js";
import { errorHandler, notFoundHandler } from "./middleware/error.js";
import { globalLimiter } from "./middleware/rateLimiter.js";
import { webhook } from "./controllers/paymentController.js";
import mongoose from "mongoose";
import cookieParser from "cookie-parser";
import pinoHttp from 'pino-http';
import { logger, scrubSensitiveQuery } from './utils/logger.js';
import { requestId } from "./middleware/requestId.js";
import { redisConnection } from "./config/redis.js";
import { minioClient, VIDEO_BUCKET } from "./config/minio.js";
import { isAllowedOrigin } from "./utils/origin.util.js";

assertProductionEnv();

const app = express();


app.set("trust proxy", 1);
app.use(requestId);
app.use(pinoHttp({ logger, genReqId: (req) => req.id, serializers: {
    req: (req) => ({ ...req, url: scrubSensitiveQuery(req.url) }),
  },
}));





app.use(
  helmet({
    // 1. CSP ko false rakhein kyunki pure REST API hai aur Swagger UI smoothly chale
    // contentSecurityPolicy: false,
    contentSecurityPolicy: process.env.NODE_ENV === "production" ? undefined : false,
    // 2. Cross-Origin allow karein taaki frontend video aur PDF bina block hue stream kar sake
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);

app.use(cors({
  origin: (origin, callback) => {
    if (isAllowedOrigin(origin)) return callback(null, true);
    return callback(new Error("Not allowed by CORS"));
  },
  credentials: true,
  exposedHeaders: ["X-Request-Id"],
  maxAge: 86400,
}));

app.use(globalLimiter);

app.use(cookieParser());

// Razorpay signature verification needs the untouched request body.
app.post(
  "/api/payments/webhook",
  express.raw({ type: "application/json" }),
  (req, res, next) => {
    req.rawBody = req.body;
    try {
      req.body = JSON.parse(req.body.toString("utf8"));
      webhook(req, res).catch(next);
    } catch (error) {
      next(error);
    }
  },
);

app.use(express.json({ limit: "1mb" }));
const withTimeout = (promise, ms) => {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("timeout")), ms);
    }),
  ]);
};

app.get("/api/health", async (_req, res) => {
  const mongoOk = mongoose.connection.readyState === 1;
  const [redisRes, minioRes] = await Promise.allSettled([
    withTimeout(redisConnection.ping(), 1500),
    withTimeout(minioClient.bucketExists(VIDEO_BUCKET), 2000),
  ]);
  const redisOk = redisRes.status === "fulfilled" && redisRes.value === "PONG";
  const minioOk = minioRes.status === "fulfilled" && Boolean(minioRes.value);
  const healthy = mongoOk && redisOk && minioOk;

  res.status(healthy ? 200 : 503).json({
    success: healthy,
    status: healthy ? "ok" : "degraded",
    service: "ma-creation-api",
    checks: { database: mongoOk, redis: redisOk, minio: minioOk },
  });
});


app.use("/api/auth", authRoutes);
app.use("/api/leads", leadRoutes);
app.use("/api/catalog", catalogRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/public", publicRoutes);
app.use("/api/public/books", publicBooksRouter);
app.use("/api/admin", adminRoutes);
app.use("/api/admin/books", adminBooksRouter);
app.use("/api/admin/lms", adminLmsRoutes);
app.use("/api/courses", courseRoutes);
app.use("/api/videos", videoRoutes);
app.use("/api/webhooks", webhookRoutes);

// localhost pr show hoga 
if (process.env.NODE_ENV !== "production") {
  app.use("/api-docs", swaggerRouter);
}



Sentry.setupExpressErrorHandler(app);

app.use(notFoundHandler);
app.use(errorHandler);


export default app;
