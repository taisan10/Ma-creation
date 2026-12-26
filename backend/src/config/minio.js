import { Client as MinioClient } from 'minio'
import { env } from './env.js'

// One shared MinIO client for the whole app, same pattern as config/db.js's
// mongoose connection. `minioClient` is used for writes (admin upload) AND
// for generating presigned URLs (playback). It talks to MinIO over
// 127.0.0.1 (fast, internal, never touches the public internet).
export const minioClient = new MinioClient({
  endPoint: env.minioEndpoint,
  port: env.minioPort,
  useSSL: env.minioUseSSL,
  accessKey: env.minioAccessKey,
  secretKey: env.minioSecretKey
})



const VIDEO_BUCKET = env.minioBucket;
const PUBLIC_ASSET_BUCKET = env.minioPublicBucket;

// Hard guard: misconfigured .env must NEVER expose private videos/PDFs publicly
if (PUBLIC_ASSET_BUCKET === VIDEO_BUCKET) {
  throw new Error(
    "[CONFIG ERROR] MINIO_PUBLIC_BUCKET must differ from MINIO_BUCKET!",
  );
}

const PUBLIC_READ_ONLY_POLICY = {
  Version: "2012-10-17",
  Statement: [
    {
      Effect: "Allow",
      Principal: { AWS: ["*"] },
      // Deliberately NO s3:ListBucket, NO s3:PutObject, NO s3:DeleteObject
      Action: ["s3:GetObject"],
      Resource: [`arn:aws:s3:::${PUBLIC_ASSET_BUCKET}/*`],
    },
  ],
};

/**
 * Private bucket for HLS videos, manifests, and paid PDF books (no public policy).
 */
/**
 * Ensures the video bucket exists and is PRIVATE (no anonymous read policy).
 * Call this once at server boot (see server.js changes in Part 3).
 * We deliberately do NOT set a public read policy -- every access to a video
 * object must go through our own presigned-URL issuance, which is where the
 * watch-count and entitlement checks happen. A public bucket would let
 * anyone with a guessed/leaked object key bypass all of that.
 */
export async function ensureVideoBucket() {
  const exists = await minioClient.bucketExists(VIDEO_BUCKET).catch(() => false);
  if (!exists) {
    await minioClient.makeBucket(VIDEO_BUCKET);
    console.log(`[minio] created private bucket "${VIDEO_BUCKET}"`);
  }
}

/**
 * Public read-only bucket for non-secret visual assets (course/video thumbnails).
 * UUID keys act as unguessable URLs; listing/writing/deleting remain blocked.
 */
export async function ensurePublicAssetBucket() {
  const exists = await minioClient.bucketExists(PUBLIC_ASSET_BUCKET).catch(() => false);
  if (!exists) {
    await minioClient.makeBucket(PUBLIC_ASSET_BUCKET);
    console.log(`[minio] created public asset bucket "${PUBLIC_ASSET_BUCKET}"`);
  }
  // Always reconcile policy idempotently on boot
  await minioClient.setBucketPolicy(
    PUBLIC_ASSET_BUCKET,
    JSON.stringify(PUBLIC_READ_ONLY_POLICY),
  );
}

export async function ensureBuckets() {
  await Promise.all([ensureVideoBucket(), ensurePublicAssetBucket()]);
}

export { VIDEO_BUCKET, PUBLIC_ASSET_BUCKET };