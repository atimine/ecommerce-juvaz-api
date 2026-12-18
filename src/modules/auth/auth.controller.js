import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import prisma from '../../config/db.js'

const passwordSchema = z
	.string()
	.min(8)
	.refine(value => Buffer.byteLength(value) <= 72)

export const loginSchema = z.object({
	email: z.string().email().trim().toLowerCase(),
	password: passwordSchema,
})

export const registerSchema = loginSchema.extend({
	firstName: z.string().trim().min(2).max(100),
	lastName: z.string().trim().min(2).max(100),
})

const publicFields = {
	id: true,
	firstName: true,
	lastName: true,
	email: true,
	role: true,
}

export const register = async (req, res) => {
	try {
		const data = registerSchema.parse(req.body)

		const passwordHash = await bcrypt.hash(data.password, 12)

		const user = await prisma.user.create({
			data: {
				firstName: data.firstName,
				lastName: data.lastName,
				email: data.email,
				passwordHash,
			},
			select: publicFields,
		})

		return res.status(201).json({
			success: true,
			user,
		})
	} catch (error) {
		if (error instanceof z.ZodError) {
			return res.status(400).json({
				message: 'Validation failed',
				errors: error.issues,
			})
		}

		if (error.code === 'P2002') {
			return res.status(409).json({
				message: 'Email already registered',
			})
		}

		console.error(error)
		return res.status(500).json({
			message: 'Internal server error',
		})
	}
}

export const login = async (req, res) => {
	try {
		const { email, password } = loginSchema.parse(req.body)

		const user = await prisma.user.findUnique({
			where: { email },
		})

		if (
			!user ||
			!user.isActive ||
			!(await bcrypt.compare(password, user.passwordHash))
		) {
			return res.status(401).json({
				message: 'Invalid credentials',
			})
		}

		const token = jwt.sign({ userId: user.id }, process.env.JWT_SECRET, {
			algorithm: 'HS256',
			expiresIn: process.env.JWT_EXPIRES_IN || '1d',
		})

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
