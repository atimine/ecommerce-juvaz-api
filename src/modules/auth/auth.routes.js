import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { authenticate } from '../../common/middlewares/auth.middleware.js'
import { adminLogin } from './auth.controller.js'
import { sendOtp, verifyOtp } from './otp.js'

const router = Router()

const authLimiter = rateLimit({
	windowMs: 15 * 60 * 1000,
	limit: 20,
})

router.post('/admin/login', authLimiter, adminLogin)

const otpLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30 })
router.post('/send-otp', rateLimit({ windowMs: 15 * 60 * 1000, limit: 5 }), sendOtp)
router.post('/verify-otp', otpLimiter, verifyOtp)

router.get('/me', authenticate, (req, res) => {
	res.json({
		success: true,
		user: req.user,
	})
})

export default router
