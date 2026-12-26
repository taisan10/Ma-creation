import User from "../models/AUTH/User.js";
import Lead from "../models/CMS/Lead.js";
import Payment from "../models/LMS/Payment.js";
import Service from "../models/CMS/Service.js";
import Plan from "../models/CMS/Plan.js";
import Page from "../models/CMS/Page.js";
import FAQ from "../models/CMS/FAQ.js";
import Partner from "../models/CMS/Partner.js";
import SiteSettings from "../models/CMS/SiteSettings.js";
import Book from "../models/LMS/Book.js";
import SecurityIncident from "../models/AUTH/SecurityIncident.js";
import { AppError } from "../utils/AppError.js";
import { broadcastCmsUpdate } from "../services/realtime.js";
import { z } from "zod";

const models = {
  services: Service,
  plans: Plan,
  pages: Page,
  faqs: FAQ,
  partners: Partner,
};

const publicResources = new Set([
  "services",
  "plans",
  "pages",
  "faqs",
  "partners",
]);

function publish(resource, action, key = null) {
  if (
    publicResources.has(resource) ||
    resource === "settings" ||
    resource === "brand" ||
    resource === "theme"
  ) {
    broadcastCmsUpdate({ resource, action, key });
  }
}


const IST_OFFSET = "+05:30";
const IST_TIMEZONE = "Asia/Kolkata";
const MS_PER_DAY = 86_400_000;
const MAX_RANGE_DAYS = 731;
const DAILY_BUCKET_MAX_DAYS = 45;

const isoDateParam = z.iso.date().optional().or(z.literal(""));
const dashboardQuerySchema = z.object({
  from: isoDateParam,
  to: isoDateParam,
});

function parseDashboardRange(query = {}) {

const parsed = dashboardQuerySchema.safeParse(query);
if (!parsed.success) {
  throw new AppError(
    "from and to must be valid YYYY-MM-DD dates",
    400,
    "VALIDATION_ERROR",
  );
}
const start = parsed.data.from
  ? new Date(`${parsed.data.from}T00:00:00.000${IST_OFFSET}`)
  : null;
const end = parsed.data.to
  ? new Date(`${parsed.data.to}T23:59:59.999${IST_OFFSET}`)
  : null;

  const effectiveEnd = end ?? (start ? new Date() : null);

  if (start && end && start > end) {
    throw new AppError(
      "'from' date cannot be after 'to' date",
      400,
      "VALIDATION_ERROR",
    );
  }

  const spanDays =
    start && effectiveEnd ? (effectiveEnd - start) / MS_PER_DAY : Infinity;
  if (spanDays > MAX_RANGE_DAYS && start) {
    throw new AppError(
      `Date range cannot exceed ${MAX_RANGE_DAYS} days`,
      400,
      "VALIDATION_ERROR",
    );
  }

  const isDaily = spanDays <= DAILY_BUCKET_MAX_DAYS;
  const createdAt = {
    ...(start ? { $gte: start } : {}),
    ...(end ? { $lte: end } : {}),
  };

  return {
    createdAtMatch: start || end ? { createdAt } : {},
    dateFormat: isDaily ? "%Y-%m-%d" : "%Y-%m",
    range: {
      from: start ? parsed.data.from || null : null,
      to: end ? parsed.data.to || null : null,
      bucket: isDaily ? "day" : "month",
    },
  };
}

function buildTrendPipeline({ match, dateFormat, metricField, accumulator }) {
  return [
    { $match: match },
    {
      $group: {
        _id: {
          $dateToString: {
            format: dateFormat,
            date: "$createdAt",
            timezone: IST_TIMEZONE,
          },
        },
        [metricField]: accumulator,
      },
    },
    { $sort: { _id: 1 } },
    { $project: { _id: 0, month: "$_id", [metricField]: 1 } },
  ];
}

export class AdminService {
  /**
   * Aggregate total counts for admin dashboard
   */
  static async getDashboardStats(query = {}) {
    const { createdAtMatch, dateFormat, range } = parseDashboardRange(query);

    const [
      users,
      leads,
      payments,
      services,
      plans,
      pages,
      faqs,
      partners,
      books,
      revenueTrend,
      userGrowth,
       recentTransactions,
      lockedUsers,
      pendingIncidents,
    ] = await Promise.all([
      User.estimatedDocumentCount(),
      Lead.estimatedDocumentCount(),
      Payment.estimatedDocumentCount(),
      Service.estimatedDocumentCount(),
      Plan.estimatedDocumentCount(),
      Page.estimatedDocumentCount(),
      FAQ.estimatedDocumentCount(),
      Partner.estimatedDocumentCount(),
      Book.estimatedDocumentCount(),

      Payment.aggregate(
        buildTrendPipeline({
          match: { status: "paid", ...createdAtMatch },
          dateFormat,
          metricField: "revenue",
          accumulator: { $sum: "$amount" },
        }),
      ).option({ maxTimeMS: 5000 }),

      User.aggregate(
        buildTrendPipeline({
          match: { isEmailVerified: true, ...createdAtMatch },
          dateFormat,
          metricField: "newUsers",
          accumulator: { $sum: 1 },
        }),
      ).option({ maxTimeMS: 5000 }),

     Payment.find()
        .select("name email user plan amount status createdAt razorpayOrderId")
        .populate("user", "name email")
        .populate("plan", "name price")
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),

      User.countDocuments({ playbackLocked: true }),
      SecurityIncident.countDocuments({ status: "pending_review" }),
    ]);
    
    return {
      users,
      leads,
      payments,
      services,
      plans,
      pages,
      faqs,
      partners,
      books,
      revenueTrend,
      userGrowth,
      recentTransactions,
      lockedUsers,
      pendingIncidents,
      range,
    };
  }
  // Users Management
  static async listUsers(limit = 500) {
    return await User.find()
      .select("-passwordHash")
      .sort({ createdAt: -1 })
      .limit(limit);
  }

  // Leads Management
  static async listLeads(limit = 500) {
    return await Lead.find().sort({ createdAt: -1 }).limit(limit);
  }

  static async updateLead(leadId, data) {
    const lead = await Lead.findByIdAndUpdate(
      leadId,
      { $set: data },
      { new: true, runValidators: true },
    );
    if (!lead) throw new AppError("Lead not found", 404, "NOT_FOUND");
    return lead;
  }

  static async deleteLead(leadId) {
    const lead = await Lead.findByIdAndDelete(leadId);
    if (!lead) throw new AppError("Lead not found", 404, "NOT_FOUND");
  }

  // Payments Management
  static async listPayments(limit = 500) {
    return await Payment.find()
      .populate("user", "name email phone company")
      .populate("plan", "name price")
      .sort({ createdAt: -1 })
      .limit(limit);
  }

  // Generic Resource CMS Management
  static getModel(resource) {
    const Model = models[resource];
    if (!Model) throw new AppError("Unknown resource", 404, "NOT_FOUND");
    return Model;
  }

  static async listResource(resource, limit = 500) {
    const Model = this.getModel(resource);
    return await Model.find().sort({ order: 1, createdAt: -1 }).limit(limit);
  }

  static async createResource(resource, data) {
    const Model = this.getModel(resource);
    const item = await Model.create(data);
    publish(resource, "created", String(item._id));
    return item;
  }

  static async updateResource(resource, id, data) {
    const Model = this.getModel(resource);
    const item = await Model.findByIdAndUpdate(
      id,
      { $set: data },
      { new: true, runValidators: true, strict: true },
    );
    if (!item) throw new AppError("Resource not found", 404, "NOT_FOUND");
    publish(resource, "updated", String(item._id));
    return item;
  }

  static async deleteResource(resource, id) {
    const Model = this.getModel(resource);
    const item = await Model.findByIdAndDelete(id);
    if (!item) throw new AppError("Resource not found", 404, "NOT_FOUND");
    publish(resource, "deleted", String(item._id));
  }

  // Settings Management
  static async getSetting(key) {
    const item = await SiteSettings.findOne({ key });
    return item || { key, value: {} };
  }

  static async upsertSetting(key, value) {
    const allowedKeys = new Set(["brand", "theme"]);
    if (!allowedKeys.has(key))
      throw new AppError("Unknown setting key", 400, "INVALID_KEY");
    const item = await SiteSettings.findOneAndUpdate(
      { key },
      { key, value },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    );
    publish("settings", "updated", key);
    return item;
  }

  // Security Incident Management & Unlock Control
  static async listSecurityIncidents(status) {
    const filter = status ? { status } : {};
    return await SecurityIncident.find(filter)
      .populate(
        "user",
        "name email phone company role recordingStrikes screenshotStrikes playbackLocked",
      )
      .populate("video", "title durationSeconds")
      .populate("course", "title")
      .sort({ createdAt: -1 })
      .limit(200);
  }

  static async approveIncidentAndUnlockPlayback(
    adminId,
    incidentId,
    adminNotes,
  ) {
    const incident = await SecurityIncident.findById(incidentId);
    if (!incident) throw new AppError("Incident not found", 404, "NOT_FOUND");

    incident.status = "approved_unlocked";
    incident.resolvedAt = new Date();
    incident.resolvedBy = adminId;
    if (adminNotes) incident.adminNotes = adminNotes;
    await incident.save();

    // Unlock the user's playback so they can resume
    await User.findByIdAndUpdate(incident.user, {
      $set: {
        playbackLocked: false,
        playbackLockedAt: null,
        recordingStrikes: 0,
        screenshotStrikes: 0,
      },
    });

    return incident;
  }

  static async revokePlanFromIncident() {
    throw new AppError(
      "Revoke plan feature is disabled",
      400,
      "FEATURE_DISABLED",
    );
  }

  static async banUserFromIncident(adminId, incidentId, adminNotes) {
    const incident = await SecurityIncident.findById(incidentId);
    if (!incident) throw new AppError("Incident not found", 404, "NOT_FOUND");

    incident.status = "user_banned";
    incident.resolvedAt = new Date();
    incident.resolvedBy = adminId;
    if (adminNotes) incident.adminNotes = adminNotes;
    await incident.save();

    // Deactivate user permanently
    await User.findByIdAndUpdate(incident.user, {
      $set: { isActive: false, playbackLocked: true },
    });

    return incident;
  }
}
