import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { authenticate } from '../../common/middlewares/auth.middleware.js'
import { adminLogin } from './auth.controller.js'
import { refreshSession, logout } from './refresh.controller.js'
import { sendOtp, verifyOtp } from './otp.js'

const router = Router()

const authLimiter = rateLimit({
	windowMs: 15 * 60 * 1000,
	limit: 20,
})

router.use((req, res, next) => {
	res.set('Cache-Control', 'no-store')
	next()
})
router.post('/admin/login', authLimiter, adminLogin)
const sessionLimiter = rateLimit({ windowMs: 60_000, limit: 60 })
router.post('/refresh', sessionLimiter, refreshSession)
router.post('/logout', sessionLimiter, logout)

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
