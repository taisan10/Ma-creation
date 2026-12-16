import { Router } from 'express'
import { asyncHandler } from '../utils/asyncHandler.js'
import { validate } from '../middleware/validate.js'
import { authenticate } from '../middleware/auth.js'
import { refreshCsrfGuard } from '../middleware/refreshCsrf.guard.js'
import { authLimiter, otpVerifyLimiter, otpResendLimiter } from '../middleware/rateLimiter.js'
import * as c from '../controllers/authController.js'
import {
  registerSchema,
  loginSchema,
  changePasswordSchema,
  verifyEmailSchema,
  resendVerificationSchema,
} from '../validators/auth.validator.js'

const router = Router()

router.post('/register', authLimiter, validate(registerSchema), asyncHandler(c.register))
router.post('/verify-email', otpVerifyLimiter, validate(verifyEmailSchema), asyncHandler(c.verifyEmail))
router.post('/resend-verification', otpResendLimiter, validate(resendVerificationSchema), asyncHandler(c.resendVerification))
router.post('/login', authLimiter, validate(loginSchema), asyncHandler(c.login))
router.post('/logout', authenticate, refreshCsrfGuard, asyncHandler(c.logout))
router.post('/logout-all', authenticate, asyncHandler(c.logoutAll))
router.post('/change-password', authenticate, validate(changePasswordSchema), asyncHandler(c.changePassword))
router.get('/me', authenticate, asyncHandler(c.me))

export default router
