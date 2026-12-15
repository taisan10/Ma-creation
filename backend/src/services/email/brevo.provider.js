import { UnrecoverableError } from "bullmq";
import { env } from "../../config/env.js";
import { EMAIL_CONFIG } from "../../config/email.js";
import { logger } from "../../utils/logger.js";

const PERMANENT_STATUSES = new Set([400, 401, 403, 404, 422]);

function providerError(message, { permanent = false, rollback = true } = {}) {
  const err = permanent ? new UnrecoverableError(message) : new Error(message);
  err.shouldRollbackQuota = rollback;
  return err;
}

export async function sendEmailViaProvider({
  toEmail,
  toName,
  subject,
  templateId,
  params,
  htmlContent,
  textContent,
  tags = [],
}) {
  if (!toEmail) throw providerError("Recipient email is required", { permanent: true });

  if (EMAIL_CONFIG.provider !== "brevo") {
    logger.info(
      {
        provider: "console",
        to: toEmail,
        templateId: templateId || null,
        subject: subject || null,
                params,
      },
      "[Email Console] Simulated dispatch",
    );
    return { provider: "console", messageId: `dev-${Date.now()}` };
  }

  if (!env.brevoApiKey) throw providerError("BREVO_API_KEY missing", { permanent: true });

  const body = {
    sender: EMAIL_CONFIG.sender,
    to: [{ email: toEmail, ...(toName ? { name: toName } : {}) }],
    ...(tags.length ? { tags } : {}),
    ...(templateId
      ? { templateId: Number(templateId), ...(params && Object.keys(params).length ? { params } : {}) }
      : { subject, ...(htmlContent ? { htmlContent } : {}), ...(textContent ? { textContent } : {}) }),
  };

  let res;
  try {
    res = await fetch(EMAIL_CONFIG.brevoApiUrl, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json", "api-key": env.brevoApiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(EMAIL_CONFIG.requestTimeoutMs),
    });
  } catch (err) {
    throw providerError(`Brevo network error: ${err.message}`, { rollback: err?.name !== "TimeoutError" });
  }

  const data = await res.json().catch(() => ({}));
  if (res.ok) return { provider: "brevo", messageId: data?.messageId || null };

  throw providerError(`Brevo (${res.status}): ${data?.message || res.statusText}`, {
    permanent: PERMANENT_STATUSES.has(res.status),
  });
}