import jwt from 'jsonwebtoken'
import { staffRoles } from '../roles.js'
import prisma from '../../config/db.js'

export const authenticate = async (req, res, next) => {
	const header = req.headers.authorization

	if (!header?.startsWith('Bearer ')) {
		return res.status(401).json({
			success: false,
			message: 'Authentication required',
		})
	}

	let decoded

	try {
		decoded = jwt.verify(header.split(' ')[1], process.env.JWT_SECRET, {
			algorithms: ['HS256'],
		})
		if (!Number.isInteger(decoded.userId) || !Number.isInteger(decoded.sid)) {
			throw new Error('Missing session')
		}
	} catch {
		return res.status(401).json({
			success: false,
			message: 'Invalid or expired token',
		})
	}

	try {
		const user = await prisma.user.findUnique({
			where: {
				id: decoded.userId,
				refreshTokens: { some: { id: decoded.sid, revokedAt: null, expiresAt: { gt: new Date() } } },
			},
			select: {
				id: true,
				firstName: true,
				lastName: true,
				email: true,
				role: true,
				isActive: true,
			},
		})

		if (!user || !user.isActive) {
			return res.status(401).json({
				success: false,
				message: 'Account unavailable',
			})
		}

		req.user = user
		next()
	} catch (error) {
		next(error)
	}
}

export const authorize = (...roles) => {
	const allowed = roles.includes('ADMIN') ? [...roles, ...staffRoles] : roles
	return (req, res, next) => {
		if (!req.user || !allowed.includes(req.user.role)) {
			return res.status(403).json({
				success: false,
				message: 'Access denied',
			})
		}

		next()
	}
}
