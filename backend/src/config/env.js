
import "dotenv/config";
export const env = {
  port: Number(process.env.PORT || 5000),
  clientUrl: process.env.CLIENT_URL || "http://localhost:5173",
  mongoUri: process.env.MONGODB_URI,
  jwtSecret: process.env.JWT_SECRET,
  streamTokenSecret: process.env.STREAM_TOKEN_SECRET || process.env.JWT_SECRET,
  jwtAccessExpiry: process.env.JWT_ACCESS_EXPIRY || "15m",
  jwtRefreshExpiry: process.env.JWT_REFRESH_EXPIRY || "12h",
  razorpayKeyId: process.env.RAZORPAY_KEY_ID,
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET,
  razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET,
  bookMaxBytes: Number(process.env.BOOK_MAX_BYTES || 50 * 1024 * 1024),

  // --- Admin credentials ---
  adminEmail: process.env.ADMIN_EMAIL,
  adminPassword: process.env.ADMIN_PASSWORD,

  // --- MinIO / video storage ---
  minioEndpoint: process.env.MINIO_ENDPOINT || "127.0.0.1",
  minioPort: Number(process.env.MINIO_PORT || 9000),
  minioUseSSL: String(process.env.MINIO_USE_SSL).toLowerCase() === "true",
  minioAccessKey: process.env.MINIO_ACCESS_KEY,
  minioSecretKey: process.env.MINIO_SECRET_KEY,
  minioBucket: process.env.MINIO_BUCKET || "ma-course-videos",
  videoWatchMultiplier: Number(process.env.VIDEO_WATCH_MULTIPLIER || 2),
  videoPlaybackUrlTtlSeconds: Number(
    process.env.VIDEO_PLAYBACK_URL_TTL_SECONDS || 1800,
  ),
};


export function assertProductionEnv() {
  const coreRequired = {
    MONGODB_URI: env.mongoUri,
    JWT_SECRET: env.jwtSecret,
    REDIS_HOST: process.env.REDIS_HOST,
  };

    for (const [key, value] of Object.entries(coreRequired)) {
    if (!value) {
      throw new Error(`[CONFIG ERROR] Core variable "${key}" is missing in .env!`);
    }
  }
  if (process.env.NODE_ENV === "production") {
    const prodRequired = {
      CLIENT_URL: process.env.CLIENT_URL,
      MINIO_ENDPOINT: process.env.MINIO_ENDPOINT,
      RAZORPAY_KEY_ID: env.razorpayKeyId,
      RAZORPAY_KEY_SECRET: env.razorpayKeySecret,
      RAZORPAY_WEBHOOK_SECRET: env.razorpayWebhookSecret,
      MINIO_ACCESS_KEY: env.minioAccessKey,
      MINIO_SECRET_KEY: env.minioSecretKey,
      MINIO_BUCKET: env.minioBucket,
      STREAM_TOKEN_SECRET: process.env.STREAM_TOKEN_SECRET ,
    };
    for (const [key, value] of Object.entries(prodRequired)) {
      if (!value) {
        throw new Error(`[PRODUCTION ERROR] "${key}" is strictly required in production!`);
      }
    }
    if (process.env.STREAM_TOKEN_SECRET === env.jwtSecret) {
      throw new Error('[PRODUCTION ERROR] "STREAM_TOKEN_SECRET" must differ from "JWT_SECRET"!');
    }
  }
}
