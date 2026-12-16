import { Router } from "express";
import { asyncHandler } from "../utils/asyncHandler.js";
import { brevoWebhook } from "../controllers/webhookController.js";

const router = Router();
router.post("/brevo", asyncHandler(brevoWebhook));

export default router;