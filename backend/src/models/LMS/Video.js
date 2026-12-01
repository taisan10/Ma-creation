import mongoose from "mongoose";

const schema = new mongoose.Schema(
  {
    course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    title: { type: String, required: true, trim: true, maxLength: 160 },
    description: { type: String, maxLength: 2000 },
    order: { type: Number, default: 0 },
    durationSeconds: { type: Number, default: 0 },
    thumbnailUrl: { type: String, maxLength: 500 },

     // 🔒 Life-Cycle Status Pipeline
    status: {
      type: String,
      enum: ["PENDING", "UPLOADING",  "QUEUED", "PROCESSING", "READY", "FAILED"],
      default: "PENDING",
      index: true,
    },
    processingProgress: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    errorMessage: {
      type: String,
      default: null,
    },
    // 🛡️ CRITICAL SECURITY: select: false ensure karta hai ki normal API calls
    // (jaise course detail, video list) me encryption key kabhi leak na ho!
    encryptionKeyHex: {
      type: String,
      select: false,
    },
    encryptionIvHex: {
      type: String,
      select: false,
    },


 // watch-count checks pass (see videoController in Part 5).
     fileSizeBytes: { type: Number },
    mimeType: { type: String, default: "video/mp4" },

     // Per-video override of the global VIDEO_WATCH_MULTIPLIER env default (2).
    // e.g. multiplier 2 means user can watch totalDuration * 2 seconds.
    // null = use global env default.
    maxWatchMultiplier: { type: Number, default: null },

    // HLS AES-128 DRM stream fields
    isHlsReady: { type: Boolean, default: false },
    hlsDirectory: { type: String, trim: true },
    hlsManifestKey: { type: String, trim: true },

    resolutionsAvailable: {
      type: [String],
      default: ["1080p", "720p", "360p"],
    },

    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

schema.index({ course: 1, order: 1 });
// schema.index({ course: 1, status: 1, active: 1, order: 1 });

export default mongoose.model("Video", schema);
