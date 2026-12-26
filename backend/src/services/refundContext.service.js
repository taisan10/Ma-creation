import mongoose from "mongoose";
import RefundTicket from "../models/LMS/RefundTicket.js";
import { AppError } from "../utils/AppError.js";
import Course from "../models/LMS/Course.js";
import Video from "../models/LMS/Video.js";
import WatchLog from "../models/LMS/WatchLog.js";

const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;

/**
 * Single round-trip ($lookup) learning progress snapshot for refund review.
 * Formatting stays in JS to keep MongoDB CPU light and logic readable.
 */
export async function getRefundLearningContext(ticketId) {
  if (!OBJECT_ID_REGEX.test(String(ticketId))) {
    throw new AppError("Invalid refund ticket ID", 400, "VALIDATION_ERROR");
  }

  const [result] = await RefundTicket.aggregate([
    { $match: { _id: new mongoose.Types.ObjectId(ticketId) } },
    { $project: { user: 1, plan: 1 } },
    {
      $lookup: {
        from: Course.collection.name,
        localField: "plan",
        foreignField: "plan",
        pipeline: [{ $project: { _id: 1, title: 1 } }],
        as: "courses",
      },
    },
    {
      $lookup: {
        from: Video.collection.name,
        let: { courseIds: "$courses._id" },
        pipeline: [
          {
  $match: {
    status: "READY",
    $expr: { $in: ["$course", "$$courseIds"] },
  },
},
{ $sort: { course: 1, order: 1 } },
          { $project: { _id: 1, course: 1, title: 1, durationSeconds: 1 } },
        ],
        as: "videos",
      },
    },
    {
      $lookup: {
        from: WatchLog.collection.name,
        let: { userId: "$user", videoIds: "$videos._id" },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ["$user", "$$userId"] },
                  { $in: ["$video", "$$videoIds"] },
                ],
              },
            },
          },
          {
            $project: {
              _id: 0,
              video: 1,
              totalWatchedSeconds: 1,
              completedWatches: 1,
              lastWatchedAt: 1,
            },
          },
        ],
        as: "logs",
      },
    },
  ]).option({ maxTimeMS: 3000 });

  if (!result) throw new AppError("Refund ticket not found", 404, "NOT_FOUND");

  const courseMap = new Map(result.courses.map((c) => [String(c._id), c.title]));
  const logMap = new Map(result.logs.map((l) => [String(l.video), l]));

  let totalDurationSeconds = 0;
  let totalWatchedSeconds = 0;
  let uniqueCoveredSeconds = 0;
  let watchedVideos = 0;
  let completedVideos = 0;
  let lastWatchedAt = null;

  const videos = result.videos.map((v) => {
    const log = logMap.get(String(v._id));
    const duration = Math.max(0, Number(v.durationSeconds) || 0);
    const watched = Math.max(0, Number(log?.totalWatchedSeconds) || 0);
    const completedWatches = Math.max(0, Number(log?.completedWatches) || 0);

    totalDurationSeconds += duration;
    totalWatchedSeconds += watched;
    uniqueCoveredSeconds += duration > 0 ? Math.min(watched, duration) : 0;
    if (watched > 0) watchedVideos += 1;
    if (completedWatches > 0) completedVideos += 1;
    if (log?.lastWatchedAt && (!lastWatchedAt || log.lastWatchedAt > lastWatchedAt)) {
      lastWatchedAt = log.lastWatchedAt;
    }

    return {
      videoId: v._id,
      title: v.title,
      courseTitle: courseMap.get(String(v.course)) || "Course",
      durationSeconds: duration,
      watchedSeconds: watched,
      completedWatches,
      lastWatchedAt: log?.lastWatchedAt || null,
    };
  });

  return {
    watchPercent:
      totalDurationSeconds > 0
        ? Math.min(100, Math.round((uniqueCoveredSeconds / totalDurationSeconds) * 100))
        : 0,
    watchedVideos,
    completedVideos,
    totalVideos: videos.length,
    totalWatchedSeconds: Math.round(totalWatchedSeconds),
    totalDurationSeconds: Math.round(totalDurationSeconds),
    lastWatchedAt,
    videos,
  };
}