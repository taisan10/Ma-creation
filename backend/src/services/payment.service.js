import crypto from "crypto";
import Razorpay from "razorpay";
import Plan from "../models/CMS/Plan.js";
import Payment, { ENTITLED_PAYMENT_STATUSES } from "../models/LMS/Payment.js";
import User from "../models/AUTH/User.js";
import { RefundService } from "./refund.service.js";
import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";
import RefundTicket from "../models/LMS/RefundTicket.js";
import { EmailService } from "./email/email.service.js";
import { logger } from "../utils/logger.js";

function enqueuePaidReceipt(payment) {
  if (!payment?._id || !payment?.email) return;
  EmailService.sendPaymentReceipt({
    paymentId: payment._id,
    userId: payment.user,
    email: payment.email,
    name: payment.name,
    planName: payment.plan?.name,
    amount: payment.amount,
    orderId: payment.razorpayOrderId,
    razorpayPaymentId: payment.razorpayPaymentId,
    paidAt: payment.verifiedAt,
  }).catch((err) => {
    logger.warn(
      { paymentId: String(payment._id), err: err.message },
      "[Payment] Receipt email enqueue failed",
    );
  });
}

function getRazorpayClient() {
  if (!env.razorpayKeyId || !env.razorpayKeySecret) {
    throw new AppError(
      "Razorpay test keys are not configured on the server",
      503,
      "PAYMENTS_NOT_CONFIGURED",
    );
  }
  return new Razorpay({
    key_id: env.razorpayKeyId,
    key_secret: env.razorpayKeySecret,
  });
}

export class PaymentService {
  /**
   * Create Razorpay order and save pending Payment document
   */
  static async createOrder({ planId, name, email, phone, company, userId }) {
    if (!userId)
      throw new AppError(
        "Authentication required to purchase a plan",
        401,
        "UNAUTHORIZED",
      );
    const plan = await Plan.findOne({ _id: planId, active: true });
    if (!plan) throw new AppError("Plan not found", 404, "NOT_FOUND");

    const dbUser = await User.findById(userId);
    if (!dbUser) throw new AppError("User not found", 404, "NOT_FOUND");
    // 🛡️ Verified DB Details First: Authenticated user ke verified data ko priority dein

    const finalName = dbUser.name || name || "Customer";
    const finalEmail = dbUser.email || email || "";
    const finalPhone = dbUser.phone || phone || "";
    const finalCompany = dbUser.company || company || "";

    const ownershipQuery = {
      plan: plan._id,
      status: { $in: ENTITLED_PAYMENT_STATUSES },
      user: userId,
    };
    const existing = await Payment.findOne(ownershipQuery);

    if (existing)
      throw new AppError(
        "You have already purchased this plan",
        409,
        "ALREADY_PURCHASED",
      );

    let order;
    try {
      order = await getRazorpayClient().orders.create({
        amount: Math.round(plan.price * 100),
        currency: "INR",
        receipt: `mac_${Date.now()}`,
        notes: {
          planId: plan._id.toString(),
          userId: userId.toString(),
          email: finalEmail,
        },
      });
    } catch (err) {
      if (err?.statusCode === 400 && err?.error?.code === "DUPLICATE_ORDER") {
        throw new AppError(
          "A payment is already in progress for this plan",
          409,
          "ALREADY_PURCHASED",
        );
      }
      throw err;
    }

    const payment = await Payment.create({
      user: userId,
      plan: plan._id,
      name: finalName,
      email: finalEmail,
      phone: finalPhone,
      company: finalCompany,
      razorpayOrderId: order.id,
      amount: plan.price,
    });

    return {
      keyId: env.razorpayKeyId,
      order,
      paymentId: payment._id,
      customer: {
        name: finalName,
        email: finalEmail,
        phone: finalPhone,
      },
      plan: { id: plan._id, name: plan.name, price: plan.price },
    };
  }

  /**
   * Verify Razorpay payment signature and mark payment paid
   */
  static async verifyPayment(
    razorpayOrderId,
    razorpayPaymentId,
    razorpaySignature,
    userId,
  ) {
    if (!env.razorpayKeySecret)
      throw new AppError(
        "Razorpay secret is not configured",
        503,
        "PAYMENTS_NOT_CONFIGURED",
      );

    const expected = crypto
      .createHmac("sha256", env.razorpayKeySecret)
      .update(`${razorpayOrderId}|${razorpayPaymentId}`)
      .digest("hex");

    const sigBuf = Buffer.from(razorpaySignature || "", "utf8");
    const expBuf = Buffer.from(expected, "utf8");

    if (
      sigBuf.length !== expBuf.length ||
      !crypto.timingSafeEqual(expBuf, sigBuf)
    ) {
      throw new AppError(
        "Payment signature verification failed",
        400,
        "INVALID_SIGNATURE",
      );
    }

    let payment = await Payment.findOneAndUpdate(
      { razorpayOrderId, user: userId, status: "created" },
      { razorpayPaymentId, status: "paid", verifiedAt: new Date() },
      { new: true },
    ).populate("plan", "name price billing duration features");

    const didTransitionToPaid = Boolean(payment);

    // 🛡️ Race Condition Fallback: Agar concurrent webhook ne ise pehle hi 'paid' mark kar diya ho
    if (!payment) {
      payment = await Payment.findOne({
        razorpayOrderId,
        user: userId,
        status: "paid",
      }).populate("plan", "name price billing duration features category");
    }
    if (!payment)
      throw new AppError(
        "Payment record not found for this order",
        404,
        "NOT_FOUND",
      );

    if (didTransitionToPaid) enqueuePaidReceipt(payment);
    return payment;
  }

  /**
   * Mark a payment as failed
   */
  static async markPaymentFailed(razorpayOrderId, userId) {
    if (!userId) return; // Bina authenticated user ke allow nahi hoga
    await Payment.findOneAndUpdate(
      { razorpayOrderId, user: userId, status: "created" },
      { status: "failed" },
      { new: true },
    );
  }

  /**
   * Fetch customer payment history (Web & Flutter Unified)
   */
  static async getUserPayments(userId) {
    const user = await User.findById(userId).select("email name phone company");
    if (!user) throw new AppError("User not found", 404, "NOT_FOUND");

    // 1. Paid aur Refunded dono orders fetch karein
    const payments = await Payment.find({
      user: user._id,
      status: { $in: ["paid", "refunded", "refund_failed", "failed"] },
    })
      .populate("plan", "name price billing duration features category")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    if (payments.length === 0) {
      return { payments: [], user };
    }

    // 2. Is student ke saare refund tickets indexed query se nikaalein
    const paymentIds = payments.map((p) => p._id);
    const tickets = await RefundTicket.find({ payment: { $in: paymentIds } })
      .select(
        "payment status reason resolutionMessage resolvedAt razorpayRefundId createdAt",
      )
      .lean();

    const ticketMap = new Map();
    for (const t of tickets) {
      ticketMap.set(String(t.payment), t);
    }

    // 3. Har payment ke sath uska refund ticket map karein
    const enrichedPayments = payments.map((p) => ({
      ...p,
      refundTicket: ticketMap.get(String(p._id)) || null,
    }));

    return { payments: enrichedPayments, user };
  }

  /**
   * Process incoming Razorpay webhook
   */
  static async handleWebhook(rawBody, signature, event, entity, payload) {
    if (!env.razorpayWebhookSecret || !signature) {
      throw new AppError("Webhook signature missing", 400, "BAD_REQUEST");
    }

    const expected = crypto
      .createHmac("sha256", env.razorpayWebhookSecret)
      .update(rawBody)
      .digest("hex");
    const sigBuf = Buffer.from(String(signature), "utf8");
    const expBuf = Buffer.from(expected, "utf8");
    if (
      expBuf.length !== sigBuf.length ||
      !crypto.timingSafeEqual(expBuf, sigBuf)
    ) {
      throw new AppError("Invalid webhook signature", 400, "BAD_REQUEST");
    }
    if (event === "payment.captured" && entity?.order_id) {
      const capturedPayment = await Payment.findOneAndUpdate(
        { razorpayOrderId: entity.order_id, status: "created" },
        {
          razorpayPaymentId: entity.id,
          status: "paid",
          verifiedAt: new Date(),
        },
        { new: true },
      ).populate("plan", "name");

      if (capturedPayment) enqueuePaidReceipt(capturedPayment);
    }

    if (event === "payment.failed" && entity?.order_id) {
      await Payment.findOneAndUpdate(
        { razorpayOrderId: entity.order_id, status: "created" },
        { status: "failed" },
      );
    }
    if (
      event === "refund.processed" ||
      event === "refund.created" ||
      event === "refund.failed"
    ) {
      const refundEntity = payload?.refund?.entity || entity;
      const paymentEntity = payload?.payment?.entity;
      const paymentId = refundEntity?.payment_id || paymentEntity?.id;
      const refundId = refundEntity?.id;
      if (paymentId) {
        if (event === "refund.failed") {
          await RefundService.handleWebhookRefundFailed(paymentId, refundId);
        } else {
          await RefundService.handleWebhookRefund(paymentId, refundId);
        }
      }
    }
  }
}
