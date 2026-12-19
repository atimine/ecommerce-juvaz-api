import bcrypt from 'bcrypt'
import { dashboardRoles } from '../../common/roles.js'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import prisma from '../../config/db.js'

const passwordSchema = z
	.string()
	.min(8)
	.refine(value => Buffer.byteLength(value) <= 72)

export const loginSchema = z.strictObject({
	email: z.string().email().trim().toLowerCase(),
	password: passwordSchema,
})

export const adminSetupSchema = loginSchema.extend({
	firstName: z.string().trim().min(2).max(100),
	lastName: z.string().trim().min(2).max(100),
})

export const publicFields = {
	id: true,
	firstName: true,
	lastName: true,
	email: true,
	role: true,
}

export const signSession = userId => jwt.sign({ userId }, process.env.JWT_SECRET, {
	algorithm: 'HS256',
	expiresIn: process.env.JWT_EXPIRES_IN || '1d',
})

export const adminLogin = async (req, res) => {
	try {
		const { email, password } = loginSchema.parse(req.body)

		const user = await prisma.user.findUnique({
			where: { email },
		})

		if (
			!user ||
			!dashboardRoles.includes(user.role) ||
			!user.isActive ||
			!user.passwordHash ||
			!(await bcrypt.compare(password, user.passwordHash))
		) {
			return res.status(401).json({
				message: 'Invalid credentials',
			})
		}

		const token = signSession(user.id)

		return res.json({
			success: true,
			token,
			user: {
				id: user.id,
				firstName: user.firstName,
				lastName: user.lastName,
				email: user.email,
				role: user.role,
			},
		})
	} catch (error) {
		if (error instanceof z.ZodError) {
			return res.status(400).json({
				message: 'Validation failed',
				errors: error.issues,
			})
		}

		console.error(error)
		return res.status(500).json({
			message: 'Internal server error',
		})
	}
}
