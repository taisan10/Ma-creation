import crypto from "crypto";
import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import { minioClient, VIDEO_BUCKET } from "../config/minio.js";

export function buildAbrPlan({
  width = 1920,
  height = 1080,
  codec = "h264",
  pixFmt = "yuv420p",
  hasAudio = true,
} = {}) {
  const safeHeight = Math.max(0, Number(height) || 0) || 1080;
  const safeWidth = Math.max(0, Number(width) || 0) || 1920;
  const canDirectCopy1080 =
    codec === "h264" &&
    pixFmt === "yuv420p" &&
    safeWidth <= 1920 &&
    safeHeight <= 1080;

  const rungs = [];
  if (safeHeight >= 900) {
    rungs.push({
      name: "1080p",
      copy: canDirectCopy1080,
      width: 1920,
      height: 1080,
      bitrate: "3500k",
      maxrate: "3800k",
      bufsize: "7000k",
      audioBitrate: "128k",
    });
  }
  if (safeHeight >= 600) {
    rungs.push({
      name: "720p",
      copy: false,
      width: 1280,
      height: 720,
      bitrate: "1500k",
      maxrate: "1600k",
      bufsize: "3000k",
      audioBitrate: "128k",
    });
  }
  rungs.push({
    name: "360p",
    copy: false,
    width: 640,
    height: 360,
    bitrate: "500k",
    maxrate: "550k",
    bufsize: "1000k",
    audioBitrate: "96k",
  });

  const encodeRungs = rungs.filter((r) => !r.copy);
  const filterParts = [];
  if (encodeRungs.length === 1) {
    const r = encodeRungs[0];
    filterParts.push(
      `[0:v]scale=w=${r.width}:h=${r.height}:force_original_aspect_ratio=decrease,pad=${r.width}:${r.height}:(ow-iw)/2:(oh-ih)/2[vout0]`,
    );
  } else if (encodeRungs.length > 1) {
    const splitLabels = encodeRungs.map((_, idx) => `[vin${idx}]`).join("");
    filterParts.push(`[0:v]split=${encodeRungs.length}${splitLabels}`);
    encodeRungs.forEach((r, idx) => {
      filterParts.push(
        `[vin${idx}]scale=w=${r.width}:h=${r.height}:force_original_aspect_ratio=decrease,pad=${r.width}:${r.height}:(ow-iw)/2:(oh-ih)/2[vout${idx}]`,
      );
    });
  }

  return { rungs, filterParts, hasAudio: Boolean(hasAudio) };
}

export class TranscodeService {
  // 1. Probe Video & Audio Metadata (Duration, Codec, PixFmt, Width, Height, HasAudio)
  static probeMetadata(rawFilePath, { signal } = {}) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        return reject(
          signal.reason instanceof Error
            ? signal.reason
            : new Error("VIDEO_DELETED_BY_ADMIN"),
        );
      }

      const ffprobe = spawn("ffprobe", [
        "-v",
        "error",
        "-show_entries",
        "stream=codec_type,codec_name,pix_fmt,width,height:format=duration",
        "-of",
        "json",
        rawFilePath,
      ]);

      let stdout = "";
      let stderr = "";
      let aborted = false;

      const onAbort = () => {
        aborted = true;
        try {
          ffprobe.kill("SIGKILL");
        } catch {}
      };
      signal?.addEventListener("abort", onAbort, { once: true });

      ffprobe.stdout.on("data", (chunk) => (stdout += chunk.toString()));
      ffprobe.stderr.on("data", (chunk) => (stderr += chunk.toString()));

      ffprobe.on("close", (code) => {
        signal?.removeEventListener("abort", onAbort);
        if (aborted) {
          return reject(
            signal?.reason instanceof Error
              ? signal.reason
              : new Error("VIDEO_DELETED_BY_ADMIN"),
          );
        }
        if (code !== 0) {
          return reject(new Error(`ffprobe failed (${code}): ${stderr}`));
        }
        try {
          const data = JSON.parse(stdout);
          const streams = Array.isArray(data.streams) ? data.streams : [];
          const videoStream = streams.find((s) => s.codec_type === "video");
          if (!videoStream)
            return reject(new Error("Invalid MP4: no video stream found"));
          const hasAudio = streams.some((s) => s.codec_type === "audio");
          resolve({
            durationSeconds: Math.ceil(Number(data.format?.duration || 0)),
            width: videoStream.width || 1920,
            height: videoStream.height || 1080,
            codec: videoStream.codec_name || "h264",
            pixFmt: videoStream.pix_fmt || "yuv420p",
            hasAudio,
          });
        } catch (err) {
          reject(new Error(`Failed to parse ffprobe output: ${err.message}`));
        }
      });

      ffprobe.on("error", (err) => {
        signal?.removeEventListener("abort", onAbort);
        reject(new Error(`ffprobe spawn error: ${err.message}`));
      });
    });
  }

  // 2. Generate Random 16-byte AES-128 DRM Key & write enc.keyinfo
  static async setupDrmKey(videoId, uploadDir) {
    const encryptionKey = crypto.randomBytes(16);
    const encryptionIv = crypto.randomBytes(16);
    const keyHex = encryptionKey.toString("hex");
    const ivHex = encryptionIv.toString("hex");

    const keyPath = path.join(uploadDir, "enc.key");
    const keyInfoPath = path.join(uploadDir, "enc.keyinfo");

    fs.writeFileSync(keyPath, encryptionKey, { mode: 0o600 });
    const keyUri = `/api/videos/${videoId}/key`;
    fs.writeFileSync(keyInfoPath, `${keyUri}\n${keyPath}\n${ivHex}\n`, {
      mode: 0o600,
    });
    return { keyInfoPath, keyHex, ivHex };
  }

  // 3. Run Smart OBS/Browser-Safe ABR FFmpeg Pipeline with Clean Abort Support
  static runFfmpegAbr({
    rawFilePath,
    hlsOutputDir,
    keyInfoPath,
    totalDurationSeconds,
    probeMeta,
    onProgress,
    signal,
  }) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        return reject(
          signal.reason instanceof Error
            ? signal.reason
            : new Error("VIDEO_DELETED_BY_ADMIN"),
        );
      }

      const plan = buildAbrPlan(probeMeta || {});
      const isLinux = process.platform === "linux";
      const binary = isLinux ? "nice" : "ffmpeg";
      const ffmpegArgs = [
        ...(isLinux ? ["-n", "19", "ffmpeg"] : []),
        "-y",
        "-threads",
        "1", // Hostinger KVM 1 vCPU limit
        "-protocol_whitelist",
        "file,crypto,data",
        "-i",
        rawFilePath,
        ...(plan.filterParts.length > 0
          ? ["-filter_complex", plan.filterParts.join(";")]
          : []),
      ];

      let encIdx = 0;
      plan.rungs.forEach((r, i) => {
        if (r.copy) {
          ffmpegArgs.push("-map", "0:v:0", `-c:v:${i}`, "copy");
        } else {
          ffmpegArgs.push(
            "-map",
            `[vout${encIdx++}]`,
            `-c:v:${i}`,
            "libx264",
            `-pix_fmt:v:${i}`,
            "yuv420p",
            `-profile:v:${i}`,
            "main",
            `-b:v:${i}`,
            r.bitrate,
            `-maxrate:v:${i}`,
            r.maxrate,
            `-bufsize:v:${i}`,
            r.bufsize,
            `-preset:v:${i}`,
            "veryfast",
            `-g:v:${i}`,
            "60",
            `-sc_threshold:v:${i}`,
            "0",
          );
        }
      });

      if (plan.hasAudio) {
        plan.rungs.forEach((r, i) => {
          ffmpegArgs.push(
            "-map",
            "0:a:0",
            `-c:a:${i}`,
            "aac",
            `-b:a:${i}`,
            r.audioBitrate,
            `-ac:a:${i}`,
            "2",
            `-ar:a:${i}`,
            "48000",
          );
        });
      }

      const varStreamMap = plan.rungs
        .map((r, i) =>
          plan.hasAudio
            ? `v:${i},a:${i},name:${r.name}`
            : `v:${i},name:${r.name}`,
        )
        .join(" ");

      ffmpegArgs.push(
        "-f",
        "hls",
        "-hls_time",
        "6",
        "-hls_playlist_type",
        "vod",
        "-hls_flags",
        "independent_segments",
        "-hls_key_info_file",
        keyInfoPath,
        "-hls_segment_filename",
        path.join(hlsOutputDir, "res_%v_seg_%03d.ts"),
        "-master_pl_name",
        "master.m3u8",
        "-var_stream_map",
        varStreamMap,
        path.join(hlsOutputDir, "res_%v.m3u8"),
      );

      const proc = spawn(binary, ffmpegArgs);
      let stderrBuffer = "";
      let aborted = false;

      const onAbort = () => {
        aborted = true;
        try {
          proc.kill("SIGKILL");
        } catch {}
      };
      signal?.addEventListener("abort", onAbort, { once: true });

      proc.stderr.on("data", (data) => {
        const text = data.toString();
        stderrBuffer = (stderrBuffer + text).slice(-2000);
        const timeMatch = text.match(/time=(\d{2}:\d{2}:\d{2}\.\d{2})/);
        if (timeMatch && totalDurationSeconds > 0 && onProgress) {
          const parts = timeMatch[1].split(":");
          const currentSec =
            parseFloat(parts[0]) * 3600 +
            parseFloat(parts[1]) * 60 +
            parseFloat(parts[2]);
          const progress = Math.min(
            90,
            Math.max(
              5,
              Math.round((currentSec / totalDurationSeconds) * 85) + 5,
            ),
          );
          Promise.resolve(onProgress(progress)).catch(() => {});
        }
      });

      proc.on("close", (code) => {
        signal?.removeEventListener("abort", onAbort);
        if (aborted) {
          return reject(
            signal?.reason instanceof Error
              ? signal.reason
              : new Error("VIDEO_DELETED_BY_ADMIN"),
          );
        }
        if (code === 0)
          resolve({ resolutionsAvailable: plan.rungs.map((r) => r.name) });
        else
          reject(
            new Error(`FFmpeg exited with error code ${code}: ${stderrBuffer}`),
          );
      });

      proc.on("error", (err) => {
        signal?.removeEventListener("abort", onAbort);
        reject(new Error(`FFmpeg spawn error: ${err.message}`));
      });
    });
  }

  static async uploadHlsToMinio({ videoId, courseId, hlsOutputDir, signal }) {
    const remoteHlsDirectory = `courses/${courseId}/${videoId}/hls`;
    const validFiles = fs.readdirSync(hlsOutputDir).filter((file) => {
      const ext = path.extname(file).toLowerCase();
      return ext === ".m3u8" || ext === ".ts";
    });

    let cursor = 0;
    const workers = Array.from(
      { length: Math.min(6, validFiles.length || 1) },
      async () => {
        while (cursor < validFiles.length) {
          if (signal?.aborted)
            throw signal.reason instanceof Error
              ? signal.reason
              : new Error("VIDEO_DELETED_BY_ADMIN");
          const file = validFiles[cursor++];
          const ext = path.extname(file).toLowerCase();
          await minioClient.fPutObject(
            VIDEO_BUCKET,
            `${remoteHlsDirectory}/${file}`,
            path.join(hlsOutputDir, file),
            {
              "Content-Type":
                ext === ".m3u8"
                  ? "application/vnd.apple.mpegurl"
                  : "video/mp2t",
              "Cache-Control":
                ext === ".ts"
                  ? "public, max-age=31536000, immutable"
                  : "no-cache",
            },
          );
        }
      },
    );
    await Promise.all(workers);
    const hlsManifestKey = `${remoteHlsDirectory}/master.m3u8`;
    console.log(
      `[MinIO Upload] Successfully uploaded HLS assets to ${remoteHlsDirectory}`,
    );

    return {
      hlsDirectory: remoteHlsDirectory,
      hlsManifestKey,
    };
  }
}
