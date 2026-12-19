import bcrypt from 'bcrypt'
import { dashboardRoles } from '../../common/roles.js'
import { issueSession } from './refresh.js'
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

		const session = await prisma.$transaction(async tx => {
			// Recheck credentials after bcrypt in case the account changed during login.
			const [current] = await tx.$queryRaw`
				SELECT id FROM "User" WHERE id = ${user.id} AND "isActive"
				AND "updatedAt" = ${user.updatedAt} FOR UPDATE
			`
			return current ? issueSession(user.id, tx) : null
		})
		if (!session) return res.status(401).json({ message: 'Invalid credentials' })

		return res.json({
			success: true,
			...session,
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
