import { z } from 'zod'
import prisma from '../../config/db.js'

import {
	addressSchema,
	idSchema,
	updateAddressSchema,
	updateProfileSchema,
} from './user.validation.js'

const publicFields = {
	id: true,
	firstName: true,
	lastName: true,
	email: true,
	phone: true,
	phoneVerifiedAt: true,
	gender: true,
	address: true,
	latitude: true,
	longitude: true,
	cart: { select: { items: { select: { quantity: true } } } },
	role: true,
	createdAt: true,
}

const transactionOptions = {
	isolationLevel: 'Serializable',
}

const handleError = (error, res, next) => {
	if (error instanceof z.ZodError) {
		return res.status(400).json({
			success: false,
			message: 'Validation failed',
			errors: error.issues,
		})
	}

	const errors = {
		P2002: [409, 'Email already in use'],
		P2025: [404, 'Record not found'],
		P2034: [409, 'Concurrent update. Please retry.'],
	}

	if (errors[error.code]) {
		const [status, message] = errors[error.code]

		return res.status(status).json({
			success: false,
			message,
		})
	}

	next(error)
}

const addressNotFound = res => {
	return res.status(404).json({
		success: false,
		message: 'Address not found',
	})
}

function profile({ cart, ...user }) {
	const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ') || null
	return {
		...user,
		fullName,
		isPhoneVerified: Boolean(user.phone && user.phoneVerifiedAt),
		cartItemCount: cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0,
	}
}

// GET PROFILE
export const getProfile = async (req, res, next) => {
	try {
		const user = await prisma.user.findUnique({
			where: { id: req.user.id },
			select: publicFields,
		})

		if (!user) {
			return res.status(404).json({
				success: false,
				message: 'User not found',
			})
		}

		res.json({ success: true, data: profile(user) })
	} catch (error) {
		handleError(error, res, next)
	}
}

// UPDATE PROFILE
export const updateProfile = async (req, res, next) => {
	try {
		const { fullName, ...data } = updateProfileSchema.parse(req.body)
		if (fullName) {
			const [firstName, ...rest] = fullName.split(/\s+/)
			data.firstName = firstName
			data.lastName = rest.join(' ')
		}
		if (data.email !== undefined && req.user.role !== 'CUSTOMER') {
			return res.status(403).json({ success: false, message: 'Only customers can edit their contact email here' })
		}
		if (data.email === '') data.email = null
		if (data.address === '') data.address = null

		const user = await prisma.user.update({
			where: { id: req.user.id },
			data,
			select: publicFields,
		})

		res.json({ success: true, data: profile(user) })
	} catch (error) {
		handleError(error, res, next)
	}
}

// GET ADDRESSES
export const getAddresses = async (req, res, next) => {
	try {
		const addresses = await prisma.address.findMany({
			where: { userId: req.user.id },
			orderBy: [{ isDefault: 'desc' }, { id: 'desc' }],
		})

		res.json({ success: true, data: addresses })
	} catch (error) {
		handleError(error, res, next)
	}
}

// CREATE ADDRESS
export const createAddress = async (req, res, next) => {
	try {
		const data = addressSchema.parse(req.body)
		const userId = req.user.id

		const address = await prisma.$transaction(async tx => {
			const currentDefault = await tx.address.findFirst({
				where: { userId, isDefault: true },
			})

			const isDefault = data.isDefault === true || !currentDefault

			if (isDefault) {
				await tx.address.updateMany({
					where: { userId, isDefault: true },
					data: { isDefault: false },
				})
			}

			return tx.address.create({
				data: {
					...data,
					userId,
					isDefault,
				},
			})
		}, transactionOptions)

		res.status(201).json({
			success: true,
			data: address,
		})
	} catch (error) {
		handleError(error, res, next)
	}
}

// UPDATE ADDRESS
export const updateAddress = async (req, res, next) => {
	try {
		const id = idSchema.parse(req.params.id)
		const data = updateAddressSchema.parse(req.body)
		const userId = req.user.id

		const address = await prisma.$transaction(async tx => {
			const existing = await tx.address.findFirst({
				where: { id, userId },
			})

			if (!existing) return null

			if (data.isDefault === true) {
				await tx.address.updateMany({
					where: { userId, isDefault: true },
					data: { isDefault: false },
				})
			}

			return tx.address.update({
				where: { id, userId },
				data,
			})
		}, transactionOptions)

		if (!address) return addressNotFound(res)

		res.json({ success: true, data: address })
	} catch (error) {
		handleError(error, res, next)
	}
}

// DELETE ADDRESS
export const deleteAddress = async (req, res, next) => {
	try {
		const id = idSchema.parse(req.params.id)
		const userId = req.user.id

		const deleted = await prisma.$transaction(async tx => {
			const address = await tx.address.findFirst({
				where: { id, userId },
			})

			if (!address) return false

			await tx.address.delete({
				where: { id, userId },
			})

			if (address.isDefault) {
				const replacement = await tx.address.findFirst({
					where: { userId },
					orderBy: { id: 'asc' },
				})

				if (replacement) {
					await tx.address.update({
						where: { id: replacement.id },
						data: { isDefault: true },
					})
				}
			}

			return true
		}, transactionOptions)

		if (!deleted) return addressNotFound(res)

		res.json({
			success: true,
			message: 'Address deleted successfully',
		})
	} catch (error) {
		handleError(error, res, next)
	}
}
