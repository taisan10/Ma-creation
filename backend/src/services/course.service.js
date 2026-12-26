import { minioClient, PUBLIC_ASSET_BUCKET } from "../config/minio.js";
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

const MONGO_DUPLICATE_KEY = 11000;

const ALLOWED_FIELDS = {
  category: ["name", "slug", "description", "order", "active"],
  course: ["category", "plan", "title", "description", "order", "active"],
  video: ["title", "description", "order", "maxWatchMultiplier", "active"],
};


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

function pickUpdatePayload(source, fields) {
  const data = pickAllowed(source, fields);
  if (!Object.keys(data).length) {
    throw new AppError("At least one valid field must be provided", 400, "BAD_REQUEST");
  }
  return data;
}

function assertFound(doc, label) {
  if (!doc) throw new AppError(`${label} not found`, 404, "NOT_FOUND");
  return doc;
}

function throwIfDuplicateKey(err, message, code) {
  if (err?.code === MONGO_DUPLICATE_KEY) {
    throw new AppError(message, 409, code);
  }
  throw err;
}

async function assertUniqueVideoTitle(courseId, title, excludeId) {
  const filter = {
    course: courseId,
    title: { $regex: new RegExp(`^${escapeRegex(title)}$`, "i") },
    ...(excludeId ? { _id: { $ne: excludeId } } : {}),
  };
  if (await Video.exists(filter)) {
    throw new AppError(
      `A video with title "${title}" already exists in this course`,
      409,
      "DUPLICATE_TITLE",
    );
  }
}

function buildCourseThumbnailUrl(course) {
  return course?.thumbnailKey
    ? `${env.publicMediaUrl}/${course.thumbnailKey}`
    : null;
}

function serializeCourse(course) {
  if (!course) return course;
  const obj = typeof course.toObject === "function" ? course.toObject() : { ...course };
  const thumbnailUrl = buildCourseThumbnailUrl(obj);
  delete obj.thumbnailKey;
  delete obj.thumbnailMimeType;
  return { ...obj, thumbnailUrl };
}

function deletePublicObject(key) {
  if (!key) return;
  // Fire-and-forget: never blocks API response p95/p99 on MinIO delete
  minioClient.removeObject(PUBLIC_ASSET_BUCKET, key).catch((err) => {
    console.error(`[MinIO] Failed to remove public asset "${key}":`, err.message);
  });
}


export class CourseService {


  // ---------------- Category operations ----------------


    static async createCategory(rawData) {
    try {
      return await Category.create(pickAllowed(rawData, ALLOWED_FIELDS.category));
    } catch (err) {
      throwIfDuplicateKey(err, "A category with this slug already exists", "DUPLICATE_SLUG");
    }
  }

    static async updateCategory(categoryId, rawData) {
    const data = pickUpdatePayload(rawData, ALLOWED_FIELDS.category);
    try {
      const category = await Category.findByIdAndUpdate(
        categoryId,
        { $set: data },
        { new: true, runValidators: true },
      ).lean();
      return assertFound(category, "Category");
    } catch (err) {
      throwIfDuplicateKey(err, "A category with this slug already exists", "DUPLICATE_SLUG");
    }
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
      .select("_id thumbnailKey")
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

     for (const c of courses) deletePublicObject(c.thumbnailKey);
    await purgeVideos(videos);
  }


  // ---------------- Course operations ----------------

    static async createCourse(rawData) {
    const data = pickAllowed(rawData, ALLOWED_FIELDS.course);
    await assertCourseRefsExist(data);
    try {
      const course = await Course.create(data);
      return serializeCourse(course);
    } catch (err) {
      throwIfDuplicateKey(
        err,
        "A course with this title already exists in this category and plan",
        "DUPLICATE_COURSE",
      );
    }
  }

  static async updateCourse(courseId, rawData) {
    const data = pickUpdatePayload(rawData, ALLOWED_FIELDS.course);
    await assertCourseRefsExist(data);
    try {
      const course = await Course.findByIdAndUpdate(
        courseId,
        { $set: data },
        { new: true, runValidators: true },
      )
        .populate("category", "name slug")
        .populate("plan", "name price")
        .lean();
    return serializeCourse(assertFound(course, "Course"));
    } catch (err) {
      throwIfDuplicateKey(
        err,
        "A course with this title already exists in this category and plan",
        "DUPLICATE_COURSE",
      );
    }
  }


    static async listCoursesAdmin(limit = DEFAULT_ADMIN_LIMIT) {
   const courses = await Course.find()
      .populate("category", "name slug")
      .populate("plan", "name price")
      .sort({ order: 1, createdAt: 1 })
      .limit(limit)
      .lean();
       return courses.map(serializeCourse);
  }


  static async deleteCourse(courseId) {
    const course = await Course.findByIdAndDelete(courseId)
      .select("_id thumbnailKey")
      .lean();
    if (!course) throw new AppError("Course not found", 404, "NOT_FOUND");

      deletePublicObject(course.thumbnailKey);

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
    const [courseExists] = await Promise.all([
      Course.exists({ _id: course }),
      assertUniqueVideoTitle(course, cleanTitle),
    ]);
    if (!courseExists) {
      throw new AppError("Course does not exist", 404, "COURSE_NOT_FOUND");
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

  static async updateVideoMeta(videoId, rawData) {
    const data = pickUpdatePayload(rawData, ALLOWED_FIELDS.video);

    if (data.title !== undefined || data.active === true) {
      const existing = assertFound(
        await Video.findById(videoId).select("course title status").lean(),
        "Video",
      );

      if (data.active === true && existing.status !== "READY") {
        throw new AppError(
          "Video can only be published after transcoding is READY",
          400,
          "VIDEO_NOT_READY",
        );
      }

      if (data.title !== undefined) {
        data.title = data.title.trim();
        if (data.title.toLowerCase() !== existing.title.toLowerCase()) {
          await assertUniqueVideoTitle(existing.course, data.title, videoId);
        }
      }
    }

    const video = await Video.findByIdAndUpdate(
      videoId,
      { $set: data },
      { new: true, runValidators: true },
    ).lean();
    return assertFound(video, "Video");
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
        thumbnailUrl: buildCourseThumbnailUrl(course),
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
        "title description order durationSeconds maxWatchMultiplier isHlsReady",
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

    static async setCourseThumbnail(courseId, { key, mimeType }) {
    let previous;
    try {
      previous = await Course.findByIdAndUpdate(
        courseId,
        { $set: { thumbnailKey: key, thumbnailMimeType: mimeType } },
        { new: false, runValidators: true },
      )
        .select("_id thumbnailKey")
        .lean();
    } catch (err) {
      deletePublicObject(key);
      throw err;
    }

    if (!previous) {
      deletePublicObject(key);
      throw new AppError("Course not found", 404, "NOT_FOUND");
    }

    if (previous.thumbnailKey && previous.thumbnailKey !== key) {
      deletePublicObject(previous.thumbnailKey);
    }

    return {
      _id: previous._id,
      thumbnailUrl: `${env.publicMediaUrl}/${key}`,
    };
  }

  static async removeCourseThumbnail(courseId) {
    const previous = await Course.findByIdAndUpdate(
      courseId,
      { $set: { thumbnailKey: null, thumbnailMimeType: null } },
      { new: false },
    )
      .select("_id thumbnailKey")
      .lean();
    assertFound(previous, "Course");

    deletePublicObject(previous.thumbnailKey);
    return { _id: previous._id, thumbnailUrl: null };
  }
}
