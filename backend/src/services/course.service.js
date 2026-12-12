import { AppError } from "../utils/AppError.js";
import Category from "../models/LMS/Category.js";
import Course from "../models/LMS/Course.js";
import Video from "../models/LMS/Video.js";
import Payment, { ENTITLED_PAYMENT_STATUSES } from "../models/LMS/Payment.js";
import WatchLog from "../models/LMS/WatchLog.js";
import { env } from "../config/env.js";
import { formatWatchProgress } from "../utils/watchProgress.util.js";
import { purgeVideoArtifacts } from "../utils/videoCleanup.util.js";

export class CourseService {
  // Category operations
  static async createCategory({ name, slug, description, order }) {
    if (!name || !slug)
      throw new AppError("name and slug are required", 400, "BAD_REQUEST");
    return await Category.create({ name, slug, description, order });
  }

  static async listCategoriesAdmin() {
    return await Category.find().sort({ order: 1, createdAt: 1 });
  }

  static async deleteCategory(categoryId) {
    const category = await Category.findById(categoryId);
    if (!category) throw new AppError("Category not found", 404, "NOT_FOUND");

    const courses = await Course.find({ category: category._id }).select("_id").lean();
    const courseIds = courses.map((c) => c._id);

    const videos = await Video.find({ course: { $in: courseIds } })
      .select("_id course hlsDirectory")
      .lean();
    await Video.deleteMany({ course: { $in: courseIds } });
    await Course.deleteMany({ category: category._id });
    await category.deleteOne();
    await Promise.allSettled(
      videos.map((v) =>
        purgeVideoArtifacts({
          videoId: v._id,
          courseId: v.course,
          hlsDirectory: v.hlsDirectory,
        }),
      ),
    );
  }

  // Course operations
  static async createCourse({
    category,
    plan,
    title,
    description,
    thumbnailUrl,
    order,
    active,
  }) {
    if (!category || !plan || !title)
      throw new AppError(
        "category, plan and title are required",
        400,
        "BAD_REQUEST",
      );
    return await Course.create({
      category,
      plan,
      title,
      description,
      thumbnailUrl,
      order,
      ...(typeof active === "boolean" ? { active } : {}),
    });
  }

  static async listCoursesAdmin() {
    return await Course.find()
      .populate("category", "name slug")
      .populate("plan", "name price")
      .sort({ order: 1, createdAt: 1 });
  }

  static async deleteCourse(courseId) {
    const course = await Course.findById(courseId);
    if (!course) throw new AppError("Course not found", 404, "NOT_FOUND");

    const videos = await Video.find({ course: course._id })
      .select("_id course hlsDirectory")
      .lean();
    await Video.deleteMany({ course: course._id });
    await course.deleteOne();
    await Promise.allSettled(
      videos.map((v) =>
        purgeVideoArtifacts({
          videoId: v._id,
          courseId: v.course,
          hlsDirectory: v.hlsDirectory,
        }),
      ),
    );
  }

  // Video operations
  static async createVideoMeta({
    course,
    title,
    description,
    order,
    durationSeconds,
    maxWatchMultiplier,
  }) {
    if (!course || !title)
      throw new AppError("course and title are required", 400, "BAD_REQUEST");

    const courseExists = await Course.exists({ _id: course });
    if (!courseExists)
      throw new AppError("Course does not exist", 404, "COURSE_NOT_FOUND");

    const cleanTitle = title.trim();
    const escaped = cleanTitle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const existingVideo = await Video.findOne({
      course,
      title: { $regex: new RegExp(`^${escaped}$`, "i") },
    });
    if (existingVideo) {
      throw new AppError(
        `A video with title "${cleanTitle}" already exists in this course`,
        409,
        "DUPLICATE_TITLE",
      );
    }

    return await Video.create({
      course,
      title: cleanTitle,
      description,
      order,
      durationSeconds,
      maxWatchMultiplier,
      status: "PENDING",
      active: false,
    });
  }

  static async listVideosAdmin(courseId) {
    const filter = courseId ? { course: courseId } : {};
    return await Video.find(filter).sort({ order: 1, createdAt: 1 }).lean();
  }

  static async deleteVideo(videoId) {
    const video = await Video.findById(videoId).select("_id course hlsDirectory");
    if (!video) throw new AppError("Video not found", 404, "NOT_FOUND");

    await video.deleteOne();
    await purgeVideoArtifacts({
      videoId: video._id,
      courseId: video.course,
      hlsDirectory: video.hlsDirectory,
    });
  }

  // Customer Course checks
  static async hasAnyPaidCourse(userId) {
    const paidPlanIds = await Payment.distinct("plan", {
      user: userId,
      status: { $in: ENTITLED_PAYMENT_STATUSES },
    });
    if (!paidPlanIds.length) return false;
    const count = await Course.countDocuments({
      plan: { $in: paidPlanIds },
      active: true,
    });
    return count > 0;
  }

  static async listUserCourses(userId) {
    const paidPlanIds = await Payment.distinct("plan", {
      user: userId,
     status: { $in: ENTITLED_PAYMENT_STATUSES },
    });
    if (paidPlanIds.length === 0) return [];

    const courses = await Course.find({
      plan: { $in: paidPlanIds },
      active: true,
    })
      .populate("category", "name slug order")
      .populate("plan", "name")
      .sort({ order: 1, createdAt: 1 });

    const grouped = new Map();
    for (const course of courses) {
      const cat = course.category;
      const key = cat?._id?.toString() || "uncategorized";
      if (!grouped.has(key)) grouped.set(key, { category: cat, courses: [] });
      grouped.get(key).courses.push({
        _id: course._id,
        title: course.title,
        description: course.description,
        thumbnailUrl: course.thumbnailUrl,
        planName: course.plan?.name,
      });
    }
    return Array.from(grouped.values());
  }

  static async getCourseVideos(courseId, userId = null) {
    const videos = await Video.find({
      course: courseId,
      status: "READY",
      active: true,
    })
      .select(
        "title description order durationSeconds thumbnailUrl maxWatchMultiplier isHlsReady",
      )
      .sort({ order: 1, createdAt: 1 })
      .lean();

    if (!userId || videos.length === 0) return videos;

    const logs = await WatchLog.find({
      user: userId,
      video: { $in: videos.map((v) => v._id) },
    })
      .select(
        "video totalWatchedSeconds lastPositionSeconds completedWatches lastWatchedAt",
      )
      .lean();

    const logMap = new Map(logs.map((l) => [String(l.video), l]));

    return videos.map((v) => {
      const log = logMap.get(String(v._id));
      const multiplier = v.maxWatchMultiplier ?? env.videoWatchMultiplier ?? 2;
      const maxAllowedSeconds = (Number(v.durationSeconds) || 0) * multiplier;
      return {
        ...v,
        ...formatWatchProgress({
          durationSeconds: v.durationSeconds,
          maxAllowedSeconds,
          watchLog: log,
        }),
        lastWatchedAt: log?.lastWatchedAt || null,
      };
    });
  }
}
