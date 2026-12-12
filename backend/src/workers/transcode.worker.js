import { Worker } from "bullmq";
import fs from "fs";
import path from "path";

import { connectDB, disconnectDB } from "../config/db.js";
import { redisOptions } from "../config/redis.js";
import { VIDEO_TRANSCODE_QUEUE } from "../queues/video.queue.js";
import { TranscodeService } from "../services/transcode.service.js";
import Video from "../models/LMS/Video.js";
import { removeTempUploadDir, deleteMinioVideoAssets, cleanupOrphanTempUploads } from "../utils/videoCleanup.util.js";

async function processTranscodeJob(job) {
  const { videoId, rawFilePath } = job.data;
  let courseId = job.data.courseId;
  

  // 🛡️ Check file existence before processing
  if (!fs.existsSync(rawFilePath)) {
    throw new Error(`Raw video file not found at: ${rawFilePath}`);
  }

  // 🛡️ Check if video was deleted from MongoDB while in queue
  const videoExists = await Video.findById(videoId).select("_id course").lean();
  if (!videoExists) {
        removeTempUploadDir(videoId);
    return;
  }

  const uploadDir = path.dirname(rawFilePath);
  const hlsOutputDir = path.join(uploadDir, "hls");
  fs.mkdirSync(hlsOutputDir, { recursive: true });

    const abortController = new AbortController();
  const abortErr = new Error("VIDEO_DELETED_BY_ADMIN");
  abortErr.name = "VideoDeletedAbortError";
  const deletePoller = setInterval(async () => {
    const exists = await Video.exists({ _id: videoId }).catch(() => true);
    if (!exists) abortController.abort(abortErr);
  }, 4000);

  try{
   // 1. Probe Metadata (Duration, Codecs)
  const meta = await TranscodeService.probeMetadata(rawFilePath, { signal: abortController.signal });

   // 2. Mark Processing with accurate duration in MongoDB
    const procDoc = await Video.findByIdAndUpdate(videoId, {
    status: "PROCESSING",
    durationSeconds: meta.durationSeconds,
    processingProgress: 5,
    errorMessage: null,
  });
  if (!procDoc) throw abortErr;

    // 3. Generate AES-128 Key & Info file
  const { keyInfoPath, keyHex, ivHex } = await TranscodeService.setupDrmKey(videoId, uploadDir);

  // 4. Run FFmpeg ABR Transcoding (1080p, 720p, 360p)
  let lastProgress = 5;
  const ffmpegResult = await TranscodeService.runFfmpegAbr({
    rawFilePath,
    hlsOutputDir,
    keyInfoPath,
    totalDurationSeconds: meta.durationSeconds,
    probeMeta: meta,
    signal: abortController.signal,
        onProgress: async (progress) => {
      if (progress - lastProgress >= 20) {
        lastProgress = progress;
        // Check if video was deleted mid-transcode by admin
        const updated = await Video.findByIdAndUpdate(videoId, { processingProgress: progress }).select("_id").lean();
                if (!updated) return abortController.abort(abortErr);
        job.updateProgress(progress).catch(() => {});
        console.log(`[Worker Progress] Video ${videoId}: ${progress}%`);
      }
    },
  });
  
  console.log(`[Worker] ✅ Transcoding finished for video ${videoId}! Multi-Bitrate HLS ready.`);

   // 5. Phase 4: Upload HLS to MinIO (Excludes enc.key automatically)
    if (!courseId) {
      courseId = videoExists?.course?.toString() || "default";
    }
    const { hlsDirectory, hlsManifestKey } = await TranscodeService.uploadHlsToMinio({
      videoId,
      courseId,
      hlsOutputDir,
      signal: abortController.signal,
    });
    // 6. Mark Video as READY in MongoDB and activate for students
    const readyDoc = await Video.findByIdAndUpdate(videoId, {
      status: "READY",
      encryptionKeyHex: keyHex,
      encryptionIvHex: ivHex,
      isHlsReady: true,
      hlsDirectory,
      hlsManifestKey,
      processingProgress: 100,
      errorMessage: null,
      active: true,
      resolutionsAvailable: ffmpegResult.resolutionsAvailable, 
    });
        if (!readyDoc) {
      await deleteMinioVideoAssets({ videoId, courseId, hlsDirectory });
      throw abortErr;
    }
    return { videoId, status: "READY", hlsManifestKey };
  } 
  finally {
        clearInterval(deletePoller);
    removeTempUploadDir(videoId);
  }
}



async function startWorker() {
  // Reusing existing connectDB
  await connectDB() ;    
  cleanupOrphanTempUploads().then((n) => n && console.log(`[Cleanup] Removed ${n} orphan temp dirs`)).catch(() => {});
  const orphanSweepTimer = setInterval(() => cleanupOrphanTempUploads().catch(() => {}), 60 * 60 * 1000);
  orphanSweepTimer.unref();

  
  const worker = new Worker(
    VIDEO_TRANSCODE_QUEUE,
    async (job) => {
              try {
        return await processTranscodeJob(job);
      } catch (err) {
        if (err?.name === "VideoDeletedAbortError" || err?.message === "VIDEO_DELETED_BY_ADMIN") {
                  await deleteMinioVideoAssets({ videoId: job.data.videoId, courseId: job.data.courseId });
          return { videoId: job.data.videoId, status: "DELETED_ABORTED" };
        }
        console.error(`[Worker Job Failed] Video ${job.data.videoId}:`, err.message);
        await Video.findByIdAndUpdate(job.data.videoId, {
          status: "FAILED",
          errorMessage: err.message,
        }).catch(() => {});
        throw err;
      }
    },
     {
      connection: redisOptions,
      concurrency: 1, // 🔒 Strict 1-Job Limit for KVM-2 2 vCPU stability
      lockDuration: 1800000, // 30 minutes lock for long lectures
    }
  );

   worker.on("active", (job) => console.log(`[Worker] Job ${job.id} active`));
  worker.on("completed", (job) => console.log(`[Worker] Job ${job.id} completed!`));
  worker.on("failed", (job, err) => console.error(`[Worker] Job ${job?.id} failed:`, err.message));

  console.log(`[BullMQ Worker] 🚀 Transcoder listening on '${VIDEO_TRANSCODE_QUEUE}' (Concurrency: 1)`);

    const shutdown = async () => {
    clearInterval(orphanSweepTimer);
    console.log("\n[Worker] Graceful shutdown...");
    try {
      await Promise.race([
        worker.close(),
        new Promise((resolve) => setTimeout(resolve, 2000)),
      ]);
    } catch {
      // ignore
    }
    await disconnectDB().catch(() => {});
    process.exit(0);
  };


   process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

startWorker();