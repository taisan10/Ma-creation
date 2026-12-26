import crypto from "node:crypto";
import { minioClient, PUBLIC_ASSET_BUCKET } from "../../config/minio.js";
import Course from "../../models/LMS/Course.js";
import { AppError } from "../../utils/AppError.js";
import { createBusboy, drain, bindAbortWatcher } from "../upload.middleware.js";

const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024; // 2 MB hard cap
const ALLOWED_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);

function detectImageType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return { mime: "image/png", ext: "png" };
  }
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { mime: "image/webp", ext: "webp" };
  }
  return null;
}

export async function uploadCourseThumbnail(req, res, next) {
  const courseId = req.params.id;
  if (!(await Course.exists({ _id: courseId }))) {
    return next(new AppError("Course not found", 404, "NOT_FOUND"));
  }

  const busboy = createBusboy(req, { files: 1, fileSize: MAX_THUMBNAIL_BYTES });
  const chunks = [];
  let fileSeen = false;
  let sizeBytes = 0;
  let done = false;

  const fail = (err) => {
    if (done) return;
    done = true;
    chunks.length = 0;
    if (!res.headersSent) next(err);
  };

  bindAbortWatcher(req, () => {
    done = true;
    chunks.length = 0;
  });

  busboy.on("file", (fieldName, fileStream, { mimeType }) => {
    if (done || fileSeen || (fieldName !== "thumbnail" && fieldName !== "file")) {
      return drain(fileStream);
    }
    fileSeen = true;

    if (!ALLOWED_MIMES.has((mimeType || "").toLowerCase())) {
      drain(fileStream);
      return fail(new AppError("Only JPEG, PNG, or WebP thumbnails are allowed.", 415, "INVALID_THUMBNAIL_TYPE"));
    }

    fileStream.on("limit", () => {
      drain(fileStream);
      fail(new AppError("Thumbnail exceeds the 2 MB maximum size.", 413, "THUMBNAIL_TOO_LARGE"));
    });

    fileStream.on("data", (chunk) => {
      if (done) return;
      sizeBytes += chunk.length;
      if (sizeBytes <= MAX_THUMBNAIL_BYTES) chunks.push(chunk);
    });

    fileStream.on("error", (err) => {
      fail(new AppError(`Upload stream error: ${err.message}`, 500, "STREAM_ERROR"));
    });
  });

  busboy.on("error", (err) => {
    fail(new AppError(`Upload parser error: ${err.message}`, 400, "BAD_REQUEST"));
  });

  busboy.on("finish", async () => {
    if (done || res.headersSent) return;
    if (!fileSeen || sizeBytes === 0) {
      return fail(new AppError("Please select a thumbnail image.", 400, "THUMBNAIL_REQUIRED"));
    }
    if (sizeBytes > MAX_THUMBNAIL_BYTES) {
      return fail(new AppError("Thumbnail exceeds the 2 MB maximum size.", 413, "THUMBNAIL_TOO_LARGE"));
    }

    const buffer = Buffer.concat(chunks, sizeBytes);
    chunks.length = 0;

    const detected = detectImageType(buffer);
    if (!detected) {
      return fail(
        new AppError("Invalid image content. Only real JPEG, PNG, or WebP files are allowed.", 415, "INVALID_THUMBNAIL_CONTENT"),
      );
    }

    const key = `courses/${courseId}/thumbnail/${crypto.randomUUID()}.${detected.ext}`;
    try {
      await minioClient.putObject(PUBLIC_ASSET_BUCKET, key, buffer, buffer.length, {
        "Content-Type": detected.mime,
        "Cache-Control": "public, max-age=31536000, immutable",
      });
      done = true;
      req.thumbnail = { key, mimeType: detected.mime };
      next();
    } catch (err) {
      fail(new AppError(`MinIO storage error: ${err.message}`, 500, "STORAGE_ERROR"));
    }
  });

  req.pipe(busboy);
}