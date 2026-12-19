import { z } from 'zod'
import { rotateSession, revokeRefreshToken } from './refresh.js'

export const refreshSchema = z.strictObject({
	refreshToken: z.string().min(1).max(256),
})

function sessionAction(action) {
	return async (req, res, next) => {
		const parsed = refreshSchema.safeParse(req.body)
		if (!parsed.success) return res.status(400).json({ success: false, errors: parsed.error.issues })
		try {
			const result = await action(parsed.data.refreshToken)
			if (!result) return res.status(401).json({ success: false, message: 'Invalid or expired refresh token' })
			return res.json({ success: true, ...result })
		} catch (error) {
			next(error)
		}
	}
}

export const refreshSession = sessionAction(rotateSession)
export const logout = sessionAction(async raw => {
	await revokeRefreshToken(raw)
	return {}
})
