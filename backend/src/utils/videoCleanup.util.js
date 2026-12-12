import fs from "node:fs";
import path from "node:path";
import { minioClient, VIDEO_BUCKET } from "../config/minio.js";
import { videoTranscodeQueue, VIDEO_TRANSCODE_QUEUE } from "../queues/video.queue.js";
import Video from "../models/LMS/Video.js";
import WatchLog from "../models/LMS/WatchLog.js";
import PlaybackSession from "../models/LMS/PlaybackSession.js";



export const UPLOAD_TMP_ROOT = "/tmp/uploads";
const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

export function removeTempUploadDir(videoId) {
  const dir = path.join(UPLOAD_TMP_ROOT, String(videoId));
  try {
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } catch (err) {
    console.warn(`[Cleanup] Failed to remove temp dir ${dir}:`, err.message);
  }
}

export async function deleteMinioVideoAssets({ videoId, courseId, hlsDirectory }) {
  const prefix =
    hlsDirectory || (courseId ? `courses/${courseId}/${videoId}/hls` : null);
  if (!prefix) return;

  try {
    const stream = minioClient.listObjects(VIDEO_BUCKET, prefix, true);
    const toDelete = [];
    for await (const obj of stream) {
      if (obj?.name) toDelete.push(obj.name);
    }
    for (let i = 0; i < toDelete.length; i += 1000) {
      await minioClient.removeObjects(VIDEO_BUCKET, toDelete.slice(i, i + 1000));
    }
  } catch (err) {
    console.error(`[MinIO] Failed to remove HLS objects for ${videoId}:`, err.message);
  }
}

export async function removeQueuedTranscodeJob(videoId) {
  const targetJobId = `transcode-${String(videoId)}`;
  try {
    const job = await videoTranscodeQueue.getJob(targetJobId);
    if (!job) return;
    try {
      await job.remove();
    } catch {
      const client = await videoTranscodeQueue.client;
      await client.del(
        `bull:${VIDEO_TRANSCODE_QUEUE}:${targetJobId}`,
        `bull:${VIDEO_TRANSCODE_QUEUE}:${targetJobId}:lock`,
      );
      await client.lrem(`bull:${VIDEO_TRANSCODE_QUEUE}:active`, 0, targetJobId);
      await client.lrem(`bull:${VIDEO_TRANSCODE_QUEUE}:wait`, 0, targetJobId);
    }
  } catch (err) {
    console.warn(`[BullMQ] Job cleanup skipped for ${targetJobId}:`, err.message);
  }
}

export async function purgeVideoArtifacts({
  videoId,
  courseId,
  hlsDirectory,
  deleteDbLogs = true,
}) {
  const vid = String(videoId);
  await Promise.allSettled([
    removeQueuedTranscodeJob(vid),
    deleteMinioVideoAssets({ videoId: vid, courseId, hlsDirectory }),
    ...(deleteDbLogs
      ? [WatchLog.deleteMany({ video: vid }), PlaybackSession.deleteMany({ video: vid })]
      : []),
  ]);
  removeTempUploadDir(vid);
}


export async function cleanupOrphanTempUploads({
  maxActiveAgeMs = 2 * 60 * 60 * 1000,
  minGraceMs = 5 * 60 * 1000,
} = {}) {
  if (!fs.existsSync(UPLOAD_TMP_ROOT)) return 0;

  const entries = fs.readdirSync(UPLOAD_TMP_ROOT, { withFileTypes: true }).filter((e) => e.isDirectory());
  if (entries.length === 0) return 0;

  const candidateIds = entries.map((e) => e.name).filter((name) => OBJECT_ID_REGEX.test(name));
  const docs = candidateIds.length
    ? await Video.find({ _id: { $in: candidateIds } }).select("_id status").lean()
    : [];
  const videoMap = new Map(docs.map((d) => [String(d._id), d]));

  let removed = 0;
  const now = Date.now();

  for (const entry of entries) {
    const fullPath = path.join(UPLOAD_TMP_ROOT, entry.name);
    let ageMs = 0;
    try {
      ageMs = now - fs.statSync(fullPath).mtimeMs;
    } catch {
      continue;
    }

    if (ageMs < minGraceMs) continue; // Shared Docker volume safety grace for brand-new uploads

    const doc = videoMap.get(entry.name);
    let shouldDelete = !OBJECT_ID_REGEX.test(entry.name) || !doc || doc.status === "READY" || doc.status === "FAILED";

    if (!shouldDelete && ageMs >= maxActiveAgeMs) {
      const queuedJob = await videoTranscodeQueue.getJob(`transcode-${entry.name}`).catch(() => null);
      if (!queuedJob) shouldDelete = true; // Dead upload/transcode with no active BullMQ job
    }

    if (shouldDelete) {
      removeTempUploadDir(entry.name);
      removed += 1;
    }
  }

  return removed;
}