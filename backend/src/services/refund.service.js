import Razorpay from "razorpay";
import RefundTicket from "../models/LMS/RefundTicket.js";
import Payment from "../models/LMS/Payment.js";
import { env } from "../config/env.js";
import { AppError } from "../utils/AppError.js";
import { getRefundLearningContext } from "./refundContext.service.js";

const razorpay = new Razorpay({
  key_id: env.razorpayKeyId,
  key_secret: env.razorpayKeySecret,
});

export class RefundService {
  // 1. Student raises ticket
  static async createTicket({ userId, paymentId, reason }) {
    const payment = await Payment.findById(paymentId);
    if (!payment || payment.user.toString() !== userId.toString()) throw new AppError("Order not found", 404);
    if (payment.status !== "paid") throw new AppError("Only paid orders can be refunded", 400);

    // 7-Day Policy Guard
    const isExpired = (Date.now() - new Date(payment.createdAt)) / 86400000 > 7;
    if (isExpired) throw new AppError("Refund window of 7 days has expired", 400);

     // Atomic duplicate guard backed by idx_refund_active_unique partial index
    try {
      return await RefundTicket.create({
        user: userId,
        payment: payment._id,
        plan: payment.plan,
        amount: payment.amount,
        razorpayPaymentId: payment.razorpayPaymentId,
        reason,
      });
    } catch (err) {
      if (err?.code === 11000) {
        throw new AppError(
          "Refund ticket already active for this order",
          409,
          "DUPLICATE_TICKET",
        );
      }
      throw err;
    }
  
  }

  // 2. Admin list tickets (TanStack handles filter/search on client)
  static async listTickets(limit = 100) {
    return await RefundTicket.find()
      .populate("user", "name email phone company")
      .populate("plan", "name price")
      .populate("payment", "razorpayOrderId createdAt amount")
      .sort({ createdAt: -1 })
      .limit(limit);
  }

  static async getRefundContext(ticketId) {
    return getRefundLearningContext(ticketId);
  }

  // 3. Admin Approves Refund
  static async approveRefund({ ticketId, adminNotes, resolutionMessage}) {
    const ticket = await RefundTicket.findOneAndUpdate(
      { _id: ticketId, status: "pending_review" },
      { status: "processing" },
      { new: true }
    );
    if (!ticket) throw new AppError("Ticket already processed or not found", 400);

    // Gateway Refund (with automatic state rollback on failure)
    let refund;
    try {
      refund = await razorpay.payments.refund(ticket.razorpayPaymentId, {
        amount: Math.round(ticket.amount * 100),
        notes: { ticketId: String(ticket._id) },
      });
    } catch (err) {
      await RefundTicket.findByIdAndUpdate(ticket._id, { status: "pending_review" });
      throw new AppError(
        `Razorpay refund failed: ${err.error?.description || err.message || "Gateway error"}`,
        502,
        "GATEWAY_REFUND_FAILED"
      );
    }

   // Parallel atomic updates after gateway success
    const now = new Date();
    const [, updatedTicket] = await Promise.all([
      Payment.findByIdAndUpdate(ticket.payment, {
        $set: {
          status: "refunded",
          refundId: refund.id,
          refundedAt: now,
        },
      }),
      RefundTicket.findByIdAndUpdate(
        ticket._id,
        {
          $set: {
            status: "approved",
            razorpayRefundId: refund.id,
            adminNotes: adminNotes || null,
            resolutionMessage: resolutionMessage || null,
            resolvedAt: now,
          },
        },
        { new: true },
      ),
    ]);

    return { success: true, refundId: refund.id, ticket: updatedTicket };
  
  }

  // 4. Admin Rejects Refund
  static async rejectRefund({ ticketId, adminNotes, resolutionMessage }) {
    const ticket = await RefundTicket.findOneAndUpdate(
      { _id: ticketId, status: "pending_review" },
      { status: "rejected",
         adminNotes: adminNotes || null,
     resolutionMessage: resolutionMessage || null,    
           resolvedAt: new Date() },
      { new: true }
    );
    if (!ticket) throw new AppError("Ticket already processed or not found", 400);

    return { success: true, ticket };
  }

  // Webhook Reconcile (idempotent self-healing for stuck "processing" tickets too)
  static async handleWebhookRefund(paymentId, refundId) {
    if (!paymentId) return;
    const now = new Date();

    await Promise.all([
      Payment.findOneAndUpdate(
        { razorpayPaymentId: paymentId, status: { $ne: "refunded" } },
        { $set: { status: "refunded", refundId, refundedAt: now } },
      ),
      RefundTicket.findOneAndUpdate(
        {
          razorpayPaymentId: paymentId,
          status: { $in: ["pending_review", "processing"] },
        },
        {
          $set: {
            status: "approved",
            razorpayRefundId: refundId,
            resolvedAt: now,
          },
        },
      ),
    ]);
  }

    static async handleWebhookRefundFailed(paymentId, refundId) {
    if (!paymentId) return;

    await Promise.all([
      // Already "refunded" ko touch nahi karta; ENTITLED_PAYMENT_STATUSES mein "refund_failed" included hai
      Payment.findOneAndUpdate(
        { razorpayPaymentId: paymentId, status: "paid" },
        { $set: { status: "refund_failed", refundId: refundId || null } },
      ),
      // Sirf stuck "processing" ticket ko wapas "pending_review" karta hai (already "approved" safe rehta hai)
            RefundTicket.findOneAndUpdate(
        { razorpayPaymentId: paymentId, status: "processing" },
        {
          $set: {
            status: "pending_review",
            adminNotes: `Gateway refund failed (${refundId || "unknown"}). Retry or settle manually.`,
          },
        },
      ),
    ]);
  }

}


