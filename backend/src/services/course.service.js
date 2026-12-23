import { AppError } from "../utils/AppError.js";
import Category from "../models/LMS/Category.js";
import Course from "../models/LMS/Course.js";
import Video from "../models/LMS/Video.js";
import Plan from "../models/CMS/Plan.js";
import Payment, { ENTITLED_PAYMENT_STATUSES } from "../models/LMS/Payment.js";
import WatchLog from "../models/LMS/WatchLog.js";
import { env } from "../config/env.js";
import { formatWatchProgress } from "../utils/watchProgress.util.js";
import { purgeVideoArtifacts } from "../utils/videoCleanup.util.js";

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;
const DEFAULT_ADMIN_LIMIT = 500;

const COURSE_REF_MODELS = {
  category: Category,
  plan: Plan,
};

const COURSE_FIELDS = [
  "category",
  "plan",
  "title",
  "description",
  "thumbnailUrl",
  "order",
  "active",
];

function pickAllowed(source, keys) {
  return Object.fromEntries(
    keys
      .filter((key) => source?.[key] !== undefined)
      .map((key) => [key, source[key]]),
  );
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function assertCourseRefsExist(data) {
  await Promise.all(
    Object.entries(COURSE_REF_MODELS)
      .filter(([key]) => data[key] !== undefined)
      .map(async ([key, Model]) => {
        if (!(await Model.exists({ _id: data[key] }))) {
          throw new AppError(
            `${key} not found`,
            404,
            `${key.toUpperCase()}_NOT_FOUND`,
          );
        }
      }),
  );
}


async function getEntitledPlanIds(userId) {
  return await Payment.distinct("plan", {
    user: userId,
    status: { $in: ENTITLED_PAYMENT_STATUSES },
  });
}

async function purgeVideos(videos) {
  if (!videos.length) return;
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


export class CourseService {


  // ---------------- Category operations ----------------


   static async createCategory({ name, slug, description, order }) {
    return await Category.create({ name, slug, description, order });
  }


 static async listCategoriesAdmin(limit = DEFAULT_ADMIN_LIMIT) {
    return await Category.find()
      .sort({ order: 1, createdAt: 1 })
      .limit(limit)
      .lean();
  }



   static async deleteCategory(categoryId) {
    const category = await Category.findByIdAndDelete(categoryId)
      .select("_id")
      .lean();
    if (!category) throw new AppError("Category not found", 404, "NOT_FOUND");

    const courses = await Course.find({ category: category._id })
      .select("_id")
      .lean();
    if (!courses.length) return;

    const courseIds = courses.map((c) => c._id);
    const videos = await Video.find({ course: { $in: courseIds } })
      .select("_id course hlsDirectory")
      .lean();

    await Promise.all([
      Video.deleteMany({ course: { $in: courseIds } }),
      Course.deleteMany({ category: category._id }),
    ]);

    await purgeVideos(videos);
  }


  // ---------------- Course operations ----------------

  static async createCourse(rawData) {
    const data = pickAllowed(rawData, COURSE_FIELDS);
    await assertCourseRefsExist(data);
    return await Course.create(data);
  }



 static async listCoursesAdmin(limit = DEFAULT_ADMIN_LIMIT) {
    return await Course.find()
      .populate("category", "name slug")
      .populate("plan", "name price")
      .sort({ order: 1, createdAt: 1 })
      .limit(limit)
      .lean();
  }

  
  static async updateCourse(courseId, rawData) {
    const data = pickAllowed(rawData, COURSE_FIELDS);
    if (!Object.keys(data).length) {
      throw new AppError(
        "At least one valid field must be provided",
        400,
        "BAD_REQUEST",
      );
    }

    await assertCourseRefsExist(data);

    const course = await Course.findByIdAndUpdate(
      courseId,
      { $set: data },
      { new: true, runValidators: true },
    )
      .populate("category", "name slug")
      .populate("plan", "name price")
      .lean();

    if (!course) throw new AppError("Course not found", 404, "NOT_FOUND");
    return course;
  }


  
  static async deleteCourse(courseId) {
    const course = await Course.findByIdAndDelete(courseId)
      .select("_id")
      .lean();
    if (!course) throw new AppError("Course not found", 404, "NOT_FOUND");

    const videos = await Video.find({ course: course._id })
      .select("_id course hlsDirectory")
      .lean();

    if (videos.length) {
      await Video.deleteMany({ course: course._id });
      await purgeVideos(videos);
    }
  }

    // ---------------- Video operations ----------------

      static async createVideoMeta({
    course,
    title,
    description,
    order,
    durationSeconds,
    maxWatchMultiplier,
  }) {
    const cleanTitle = title.trim();
    const [courseExists, existingVideo] = await Promise.all([
      Course.exists({ _id: course }),
      Video.exists({
        course,
        title: { $regex: new RegExp(`^${escapeRegex(cleanTitle)}$`, "i") },
      }),
    ]);

    if (!courseExists) {
      throw new AppError("Course does not exist", 404, "COURSE_NOT_FOUND");
    }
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

    static async listVideosAdmin(courseId, limit = DEFAULT_ADMIN_LIMIT) {
    if (
      courseId !== undefined &&
      (typeof courseId !== "string" || !OBJECT_ID_REGEX.test(courseId))
    ) {
      throw new AppError("Invalid course ID format", 400, "VALIDATION_ERROR");
    }

    const filter = courseId ? { course: courseId } : {};
    return await Video.find(filter)
      .sort({ order: 1, createdAt: 1 })
      .limit(limit)
      .lean();
  }
  

  static async reorderVideos(courseId, orderedIds) {
    const existingVideos = await Video.find({ course: courseId })
      .select("_id")
      .lean();
    const existingSet = new Set(existingVideos.map((v) => String(v._id)));

    const isValidOrder =
      existingVideos.length === orderedIds.length &&
      orderedIds.every((id) => existingSet.has(id));

    if (!isValidOrder) {
      throw new AppError(
        "Video list is out of date or contains invalid videos. Please refresh and try again.",
        400,
        "INVALID_VIDEO_ORDER",
      );
    }

    await Video.bulkWrite(
      orderedIds.map((id, index) => ({
        updateOne: {
          filter: { _id: id, course: courseId },
          update: { $set: { order: index } },
        },
      })),
      { ordered: false },
    );

    return await Video.find({ course: courseId })
      .sort({ order: 1, createdAt: 1 })
      .lean();
  }
  
  static async deleteVideo(videoId) {
    const video = await Video.findByIdAndDelete(videoId)
      .select("_id course hlsDirectory")
      .lean();
    if (!video) throw new AppError("Video not found", 404, "NOT_FOUND");

    await purgeVideoArtifacts({
      videoId: video._id,
      courseId: video.course,
      hlsDirectory: video.hlsDirectory,
    });
  }

  // ---------------- Customer Course checks ----------------

  
  static async hasAnyPaidCourse(userId) {
    const paidPlanIds = await getEntitledPlanIds(userId);
    if (!paidPlanIds.length) return false;
    return Boolean(
      await Course.exists({ plan: { $in: paidPlanIds }, active: true }),
    );
  }


   static async listUserCourses(userId) {
    const paidPlanIds = await getEntitledPlanIds(userId);
    if (!paidPlanIds.length) return [];

    const courses = await Course.find({
      plan: { $in: paidPlanIds },
      active: true,
    })
      .populate("category", "name slug order")
      .populate("plan", "name")
      .sort({ order: 1, createdAt: 1 })
      .lean();

    const grouped = new Map();
    for (const course of courses) {
      const cat = course.category;
      const key = cat?._id ? String(cat._id) : "uncategorized";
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

    if (!userId || !videos.length) return videos;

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
