import { WebhookService } from "../services/email/webhook.service.js";

export async function brevoWebhook(req, res) {
  const bearer = req.headers.authorization?.startsWith("Bearer ")
    ? req.headers.authorization.slice(7).trim()
    : "";
  const providedSecret = req.headers["x-webhook-secret"] || bearer;

  const processed = await WebhookService.handleBrevoEvents(providedSecret, req.body);
  return res.json({ success: true, processed });
}