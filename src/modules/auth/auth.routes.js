import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { authenticate } from '../../common/middlewares/auth.middleware.js'
import { login, register } from './auth.controller.js'

const router = Router()

const authLimiter = rateLimit({
	windowMs: 15 * 60 * 1000,
	limit: 20,
})

router.post('/register', authLimiter, register)
router.post('/login', authLimiter, login)

router.get('/me', authenticate, (req, res) => {
	res.json({
		success: true,
		user: req.user,
	})
})

export default router
