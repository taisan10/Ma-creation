import { EMAIL_CONFIG } from "../../config/email.js";
import { EMAIL_JOB_TYPES, enqueueEmailJob } from "../../queues/email.queue.js";

function dispatch(name, priority, jobId, { userId = null, toEmail, toName, ...rest }) {
  if (!toEmail) return null;
  return enqueueEmailJob({ name, priority, jobId, data: { userId: userId ? String(userId) : null, toEmail, toName, ...rest } });
}

const OTP_TEMPLATES = {
  verify_email: {
    templateId: EMAIL_CONFIG.templates.otp,
    subject: "MA Creation Verification Code",
  },
  reset_password: {
    templateId: EMAIL_CONFIG.templates.resetPassword,
    subject: "MA Creation Password Reset Code",
  },
};

export class EmailService {
  static sendOtpEmail({ userId, email, name, otp, expiresInMinutes, emailHash, attemptNumber, purpose = "verify_email" }) {
    const tpl = OTP_TEMPLATES[purpose] || OTP_TEMPLATES.verify_email;
    return dispatch(EMAIL_JOB_TYPES.OTP, EMAIL_CONFIG.priority.HIGH, `otp-${purpose}-${emailHash}-${attemptNumber}`, {
      userId,
      toEmail: email,
      toName: name,
      templateId: tpl.templateId,
      params: { name: name || "Learner", otp, expiryMinutes: expiresInMinutes },
      subject: tpl.subject,
      tags: ["auth", purpose],
    });
  }

  static sendPaymentReceipt({ paymentId, userId, email, name, planName, amount, orderId, razorpayPaymentId, paidAt }) {
    return dispatch(EMAIL_JOB_TYPES.PAYMENT_RECEIPT, EMAIL_CONFIG.priority.MEDIUM, `receipt-${String(paymentId)}`, {
      userId,
      toEmail: email,
      toName: name,
      templateId: EMAIL_CONFIG.templates.receipt,
      params: {
        name: name || "Customer",
        planName: planName || "Course Plan",
        amount: Number(amount || 0),
        orderId: orderId || "",
        paymentId: razorpayPaymentId || "",
        paidAt: (paidAt ? new Date(paidAt) : new Date()).toISOString().slice(0, 10),
      },
      subject: `Payment Receipt - ${planName || "MA Creation"}`,
      tags: ["payment", "receipt"],
    });
  }

  static sendAdminQuotaAlert({ used, limit, utcDate }) {
    return dispatch(EMAIL_JOB_TYPES.ADMIN_QUOTA_ALERT, EMAIL_CONFIG.priority.HIGH, `admin-quota-${utcDate}`, {
      toEmail: EMAIL_CONFIG.adminAlertEmail,
      toName: "MA Creation Admin",
      subject: `[Alert] Brevo Daily Email Quota Reached ${used}/${limit}`,
      textContent: `Daily email usage on ${utcDate} (UTC) reached ${used}/${limit}. Low/medium jobs auto-defer at ${EMAIL_CONFIG.quota.reserveAt}.`,
      tags: ["admin", "quota-alert"],
    });
  }

  static sendTemplateEmail({ userId, toEmail, toName, templateId, params = {}, subject, priority = EMAIL_CONFIG.priority.LOW, tags = [], jobId }) {
    return dispatch(EMAIL_JOB_TYPES.TEMPLATE, priority, jobId, { userId, toEmail, toName, templateId, params, subject, tags });
  }
}