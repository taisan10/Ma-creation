import { randomUUID } from "crypto";
import { AppError } from "../utils/AppError.js";
import { env } from "../config/env.js";
import WatchLog from "../models/LMS/WatchLog.js";
import PlaybackSession from "../models/LMS/PlaybackSession.js";
import Video from "../models/LMS/Video.js";
import User from "../models/AUTH/User.js";
import SecurityIncident from "../models/AUTH/SecurityIncident.js";
import jwt from "jsonwebtoken";
import { minioClient, VIDEO_BUCKET } from "../config/minio.js";
import { formatWatchProgress } from "../utils/watchProgress.util.js";
import { isAllowedOrigin } from "../utils/origin.util.js";

const MIN_PLAYBACK_TTL_SECONDS = 1800; // Minimum 30 minutes
const MAX_PLAYBACK_TTL_SECONDS = 21600; // Hard cap 6 hours
 
export function getPlaybackTtlSeconds(durationSeconds = 0) {
  const configuredFloor = Number(env.videoPlaybackUrlTtlSeconds) || 0;
  const minTtl = Math.max(MIN_PLAYBACK_TTL_SECONDS, configuredFloor);
  const duration = Math.max(0, Number(durationSeconds) || 0);
  const dynamicTtl = Math.ceil(duration * 1.5);
  return Math.min(MAX_PLAYBACK_TTL_SECONDS, Math.max(minTtl, dynamicTtl));
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function withQuery(uri, querySuffix) {
  if (!querySuffix) return uri;
  return `${uri}${uri.includes("?") ? "&" : "?"}${querySuffix}`;
}

function rewriteHlsPlaylist(content, { videoId, st, tk, isMaster }) {
  const stPart = `st=${encodeURIComponent(st)}`;
  const tkPart = tk ? `tk=${encodeURIComponent(tk)}` : "";
  const mediaQuery = isMaster && tkPart ? `${stPart}&${tkPart}` : stPart;
  const keyTokenQuery = tk ? `token=${encodeURIComponent(tk)}` : "";
  const keyPrefix = `/videos/${videoId}/key`;

  return content
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;

      if (!trimmed.startsWith("#")) {
        return withQuery(trimmed, mediaQuery);
      }

      if (keyTokenQuery && trimmed.startsWith("#EXT-X-KEY:")) {
        return line.replace(/URI="([^"]+)"/, (match, uri) =>
          uri.includes(keyPrefix)
            ? `URI="${withQuery(uri, keyTokenQuery)}"`
            : match,
        );
      }

      if (isMaster && trimmed.startsWith("#EXT-X-MEDIA:")) {
        return line.replace(
          /URI="([^"]+)"/,
          (_match, uri) => `URI="${withQuery(uri, mediaQuery)}"`,
        );
      }

      return line;
    })
    .join("\n");
}

async function readMinioTextObject(objectKey) {
  const stream = await minioClient.getObject(VIDEO_BUCKET, objectKey);
  const chunks = [];
  for await (const chunk of stream) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf-8");
}

export class VideoService {
  //  * Request a secure, time-bound playback token enforcing max watch limit and lock status

  static async requestPlaybackToken({
    video,
    userId,
    ip,
    userAgent,
    playbackLocked,
    isAdmin = false,
  }) {
    if (!isAdmin && playbackLocked) {
      const lastIncident = await SecurityIncident.findOne({
        user: userId,
        status: "pending_review",
      })
        .sort({ createdAt: -1 })
        .select("lastWatchedSeconds")
        .lean();
      const lastSecs = lastIncident?.lastWatchedSeconds || 0;
      throw new AppError(
        `Playback is locked due to suspected screen recording or capture attempt. Please wait for Admin approval to resume from ${Math.floor(lastSecs / 60)}m ${lastSecs % 60}s.`,
        403,
        "PLAYBACK_LOCKED_PENDING_ADMIN",
      );
    }

    const duration = Math.max(0, Number(video.durationSeconds) || 0);
    const multiplier = video.maxWatchMultiplier ?? env.videoWatchMultiplier;
    const maxAllowedSeconds = duration * multiplier;
    let existingLog = null;

    if (!isAdmin) {
      existingLog = await WatchLog.findOne({
        user: userId,
        video: video._id,
      })
        .select("totalWatchedSeconds lastPositionSeconds completedWatches ")
        .lean();

      if (
        maxAllowedSeconds > 0 &&
        (existingLog?.totalWatchedSeconds || 0) >= maxAllowedSeconds
      ) {
        throw new AppError(
          `You have already watched this video for ${Math.floor(existingLog.totalWatchedSeconds / 60)} minutes, which is the maximum allowed on your plan.`,
          403,
          "WATCH_LIMIT_REACHED",
        );
      }
    }
    if (!video.isHlsReady || !video.hlsManifestKey) {
      throw new AppError(
        "HLS stream not ready for this video",
        409,
        "HLS_NOT_READY",
      );
    }
    const token = randomUUID();
    const ttlSeconds = getPlaybackTtlSeconds(video.durationSeconds);
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

    await PlaybackSession.create({
      user: userId,
      video: video._id,
      token,
      expiresAt,
      maxAllowedSeconds,
      videoDurationSeconds: duration,
      ip,
      userAgent,
    });

    const url = `/api/videos/${video._id}/hls/manifest.m3u8?token=${encodeURIComponent(token)}`;
    const { watchLimitReached: _ignored, ...progress } = formatWatchProgress({
      durationSeconds: duration,
      maxAllowedSeconds,
      watchLog: existingLog,
    });

    return {
      url,
      hlsUrl: url,
      sessionToken: token,
      token,
      expiresAt,
      multiplier,
      ...progress,
      clientIp: ip,
    };
  }

  /**
   * Secure key delivery: Verifies entitlement and watch quota before serving AES-128 key
   */
  static async getVideoKey({
    video,
    userId,
    req,
    playbackLocked,
    isAdmin = false,
  }) {
    if (!isAdmin && playbackLocked) {
      throw new AppError(
        "Playback locked by security policy. Admin approval required.",
        403,
        "PLAYBACK_LOCKED",
      );
    }

      if (req) {
    const origin = req.headers.origin || req.headers.referer || "";
    if (origin && !isAllowedOrigin(origin)) {
      throw new AppError("Key request from unauthorized domain denied", 403, "UNAUTHORIZED_DOMAIN");
    }
  }


    const multiplier =
      video.maxWatchMultiplier ?? env.videoWatchMultiplier ?? 2;
    const maxAllowedSeconds = (video.durationSeconds || 0) * multiplier;

    if (!isAdmin && maxAllowedSeconds > 0) {
      const existingLog = await WatchLog.findOne({
        user: userId,
        video: video._id,
      })
        .select("totalWatchedSeconds")
        .lean();
      const currentSeconds = existingLog?.totalWatchedSeconds || 0;
      if (currentSeconds >= maxAllowedSeconds) {
        throw new AppError(
          "Watch limit reached for this video. Key delivery denied.",
          403,
          "WATCH_LIMIT_REACHED",
        );
      }
    }

    // 2. Fetch Actual AES-128 key from MongoDB (Explicity selecting hidden key field)
    if (!video.encryptionKeyHex) {
      throw new AppError(
        "Encryption key missing for this video",
        404,
        "KEY_NOT_FOUND",
      );
    }

    return Buffer.from(video.encryptionKeyHex, "hex");
  }

  static async updateWatchProgress({
    session,
    userId,
    videoId,
    deltaSeconds,
    positionSeconds,
    markEndedHistory = false,
  }) {
    const duration = Math.max(
      0,
      typeof session?.videoDurationSeconds === "number"
        ? session.videoDurationSeconds
        : Number(
            (await Video.findById(videoId).select("durationSeconds").lean())
              ?.durationSeconds,
          ) || 0,
    );

    const now = new Date();
    const setFields = { lastWatchedAt: now };
    const incFields =
      deltaSeconds > 0 ? { totalWatchedSeconds: deltaSeconds } : {};

    if (Number.isFinite(Number(positionSeconds))) {
      const clampedPos =
        duration > 0
          ? Math.min(duration, Math.max(0, Math.floor(Number(positionSeconds))))
          : Math.max(0, Math.floor(Number(positionSeconds)));
      const endThreshold =
        duration > 15 ? duration - 10 : duration > 3 ? duration - 2 : duration;
      if (duration > 0 && clampedPos >= endThreshold) {
        setFields.lastPositionSeconds = 0;
        const existing = await WatchLog.findOne({
          user: userId,
          video: videoId,
        })
          .select("totalWatchedSeconds lastPositionSeconds lastCompletedAt")
          .lean();
        const cooldownOk =
          !existing?.lastCompletedAt ||
          now.getTime() - new Date(existing.lastCompletedAt).getTime() >=
            30_000;
        const hasRealWatch =
          (existing?.totalWatchedSeconds || 0) + deltaSeconds > 0 &&
          ((existing?.lastPositionSeconds || 0) > 0 || deltaSeconds > 0);

        if (cooldownOk && hasRealWatch) {
          incFields.completedWatches = 1;
          setFields.lastCompletedAt = now;
        }
      } else {
        setFields.lastPositionSeconds = clampedPos;
      }
    }
    const updateDoc = {
      $set: setFields,
      ...(Object.keys(incFields).length ? { $inc: incFields } : {}),
    };

    const updated = await WatchLog.findOneAndUpdate(
      { user: userId, video: videoId },
      updateDoc,
      { upsert: true, new: true },
    );

    if (markEndedHistory) {
      await WatchLog.findOneAndUpdate(
        { user: userId, video: videoId, "history.0": { $exists: true } },
        { $set: { "history.$[last].endedAt": now } },
        { arrayFilters: [{ "last.endedAt": { $exists: false } }] },
      ).catch(() => {});
    }

    return formatWatchProgress({
      durationSeconds: duration,
      maxAllowedSeconds: session?.maxAllowedSeconds || 0,
      watchLog: updated,
    });
  }

  //  Handle video player lifecycle events (started, heartbeat, recording/incognito, ended)

  static async reportWatchEvent({
    token,
    type,
    seconds,
    positionSeconds,
    userId,
    videoId,
  }) {
    if (!token || !type)
      throw new AppError("token and type are required", 400, "BAD_REQUEST");

    const session = await PlaybackSession.findOne({
      token,
      user: userId,
      video: videoId,
    });

    if (!session || (session.expiresAt && session.expiresAt <= new Date()))
      throw new AppError(
        "Playback session not found or expired",
        404,
        "SESSION_NOT_FOUND",
      );

      const safeSeconds = Math.max(0, Math.min(60, Math.floor(Number(seconds) || 0)));
    if (type === "started") {
      if (!session.consumed) {
        session.consumed = true;
        await session.save();

        await WatchLog.findOneAndUpdate(
          { user: userId, video: videoId },
          {
            $inc: { totalWatchedSeconds: safeSeconds },
            $set: { lastWatchedAt: new Date() },
            $push: { history: { startedAt: new Date(), suspicious: false } },
          },
          { upsert: true, new: true },
        );
      }
      return { counted: true };
    }

       if (type === "incognito_suspected" || type === "blur_suspected") {
      // Soft warnings never increment strikes or permanently lock user account
      if (type === "incognito_suspected") {
        session.consumed = true;
        session.expiresAt = new Date();
      }
      if (!session.flags.includes(type)) session.flags.push(type);
      if (type === "incognito_suspected" || session.isModified("flags")) {
        await session.save();
      }
      return {
        flagged: type,
        locked: false,
        message:
          type === "incognito_suspected"
            ? "Please open in normal window"
            : "Playback paused due to focus loss",
      };
    }

       const STRIKE_RULES = {
      recording_suspected: { field: "recordingStrikes", max: 3, label: "Screen recording" },
      screenshot_suspected: { field: "screenshotStrikes", max: 5, label: "Screenshot" },
    };
    const strikeRule = STRIKE_RULES[type];
    if (strikeRule) {
      // 1. Immediately kill active playback session so capture stops right away
      session.consumed = true;
      session.expiresAt = new Date();
      session.flags.push(type);
      await session.save();

      // 2. Increment counter atomically; lock only once threshold (3 recording / 5 screenshot) is reached
      const updatedUser = await User.findByIdAndUpdate(
        userId,
        { $inc: { [strikeRule.field]: 1 } },
        { new: true },
      )
        .select(`${strikeRule.field} playbackLocked`)
        .lean();

      const strikes = updatedUser?.[strikeRule.field] || 1;
      if (strikes < strikeRule.max && !updatedUser?.playbackLocked) {
        return {
          flagged: type,
          locked: false,
          strikes,
          maxStrikes: strikeRule.max,
          warningsRemaining: strikeRule.max - strikes,
          message: `${strikeRule.label} detected (Warning ${strikes}/${strikeRule.max}). Account will lock after ${strikeRule.max} attempts.`,
        };
      }

      await User.findByIdAndUpdate(userId, {
        $set: { playbackLocked: true, playbackLockedAt: new Date() },
      });

      // 3. Find latest watch progress to preserve exact time
      const watchLog = await WatchLog.findOneAndUpdate(
        { user: userId, video: videoId },
        {
          $push: {
            history: { startedAt: new Date(), suspicious: true, reason: type },
          },
        },
        { upsert: true, new: true },
      )
        .select("totalWatchedSeconds")
        .lean();
      const lastWatchedSeconds = watchLog?.totalWatchedSeconds || 0;

      // 4. Create SecurityIncident for Admin Review
      const videoDoc = await Video.findById(videoId).select("course").lean();
      await SecurityIncident.create({
        user: userId,
        video: videoId,
        course: videoDoc?.course,
        type,
        ip: session.ip,
        userAgent: session.userAgent,
        lastWatchedSeconds,
        status: "pending_review",
      });

      return { flagged: type, locked: true, lastWatchedSeconds };
    }

    
    if (type === "heartbeat" || type === "ended") {
      return await VideoService.updateWatchProgress({
        session,
        userId,
        videoId,
        deltaSeconds: safeSeconds,
        positionSeconds,
        markEndedHistory: type === "ended",
      });
    }

    throw new AppError(`Unknown watch-event type: ${type}`, 400, "BAD_REQUEST");
  }

  static verifyStreamTokenPayload({ st, videoId }) {
    if (!st || typeof st !== "string") {
      throw new AppError("Stream token required", 401, "UNAUTHORIZED");
    }
    try {
      const payload = jwt.verify(st, env.streamTokenSecret);
      if (payload.typ !== "hls" || payload.vid !== videoId || !payload.dir) {
        throw new AppError("Invalid stream token scope", 403, "FORBIDDEN");
      }
      return payload;
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(
        "Stream token expired or invalid",
        401,
        "UNAUTHORIZED",
      );
    }
  }

  static async getHlsManifestContent({ video, userId, queryToken }) {
    if (!video.isHlsReady || !video.hlsManifestKey) {
      throw new AppError(
        "HLS stream not ready for this video",
        409,
        "HLS_NOT_READY",
      );
    }

    const rawContent = await readMinioTextObject(video.hlsManifestKey);
    const ttlSeconds = getPlaybackTtlSeconds(video.durationSeconds);
    const st = jwt.sign(
      {
        typ: "hls",
        vid: String(video._id),
        dir: video.hlsDirectory,
        sub: userId,
      },
      env.streamTokenSecret,
      { expiresIn: ttlSeconds },
    );

    const token = typeof queryToken === "string" ? queryToken : null;
    const tk = token && UUID_REGEX.test(token) ? token : null;

        return rewriteHlsPlaylist(rawContent, {
      videoId: String(video._id),
      st,
      tk,
      isMaster: true,
    });
  }

  static async getHlsSegmentResource({ segment, videoId, dir, st, queryTk }) {

 
    if (!/^[a-zA-Z0-9_-]+\.(m3u8|ts)$/.test(segment)) {
      throw new AppError("Invalid segment requested", 400, "BAD_REQUEST");
    }

    const objectKey = `${dir}/${segment}`;

    if (segment.endsWith(".m3u8")) {
      const rawContent = await readMinioTextObject(objectKey);
      const tk =
        typeof queryTk === "string" && UUID_REGEX.test(queryTk)
          ? queryTk
          : null;
      const content = rewriteHlsPlaylist(rawContent, {
        videoId,
        st: String(st),
        tk,
        isMaster: false,
      });
      return { isPlaylist: true, content };
    }

    const stream = await minioClient.getObject(VIDEO_BUCKET, objectKey);
    return { isPlaylist: false, stream };
  }
}
