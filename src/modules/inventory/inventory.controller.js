import { z } from 'zod'
import prisma from '../../config/db.js'

import {
	adjustStockSchema,
	idSchema,
	inventoryQuerySchema,
} from './inventory.validation.js'

const handleError = (error, res, next) => {
	if (error instanceof z.ZodError) {
		return res.status(400).json({
			success: false,
			message: 'Validation failed',
			errors: error.issues,
		})
	}

	if (error.code === 'P2034') {
		return res.status(409).json({
			success: false,
			message: 'Concurrent update. Please retry.',
		})
	}

	next(error)
}

// GET INVENTORY
export const getInventory = async (req, res, next) => {
	try {
		const { lowStock, threshold, productId, page, limit } =
			inventoryQuerySchema.parse(req.query)

		const where = {}

		if (productId) where.productId = productId

		if (lowStock === 'true') {
			where.stock = { lte: threshold }
		}

		if (lowStock === 'false') {
			where.stock = { gt: threshold }
		}

		const [variants, total] = await prisma.$transaction([
			prisma.productVariant.findMany({
				where,
				include: {
					product: {
						select: {
							id: true,
							name: true,
							isActive: true,
						},
					},
				},
				orderBy: [{ stock: 'asc' }, { id: 'asc' }],
				skip: (page - 1) * limit,
				take: limit,
			}),
			prisma.productVariant.count({ where }),
		])

		res.json({
			success: true,
			data: variants.map(variant => ({
				...variant,
				stockStatus:
					variant.stock === 0
						? 'OUT_OF_STOCK'
						: variant.stock <= threshold
							? 'LOW_STOCK'
							: 'IN_STOCK',
			})),
			pagination: {
				page,
				limit,
				total,
				totalPages: Math.ceil(total / limit),
			},
		})
	} catch (error) {
		handleError(error, res, next)
	}
}

// INVENTORY SUMMARY
export const getInventorySummary = async (req, res, next) => {
	try {
		const { threshold } = inventoryQuerySchema.parse(req.query)

		const where = {
			isActive: true,
			product: {
				isActive: true,
				category: { isActive: true },
			},
		}

		const [total, outOfStock, lowStock, inStock, inventory] =
			await prisma.$transaction([
				prisma.productVariant.count({ where }),

				prisma.productVariant.count({
					where: { ...where, stock: 0 },
				}),

				prisma.productVariant.count({
					where: {
						...where,
						stock: { gt: 0, lte: threshold },
					},
				}),

				prisma.productVariant.count({
					where: {
						...where,
						stock: { gt: threshold },
					},
				}),

				prisma.productVariant.aggregate({
					where,
					_sum: { stock: true },
				}),
			])

		res.json({
			success: true,
			data: {
				totalVariants: total,
				totalUnits: inventory._sum.stock ?? 0,
				outOfStock,
				lowStock,
				inStock,
				threshold,
			},
		})
	} catch (error) {
		handleError(error, res, next)
	}
}

// ADJUST STOCK
export const adjustStock = async (req, res, next) => {
	try {
		const id = idSchema.parse(req.params.id)
		const { quantity, type } = adjustStockSchema.parse(req.body)

		const result = await prisma.$transaction(
			async tx => {
				const variant = await tx.productVariant.findUnique({
					where: { id },
				})

				if (!variant) {
					return {
						status: 404,
						message: 'Variant not found',
					}
				}

				const newStock =
					type === 'INCREASE'
						? variant.stock + quantity
						: variant.stock - quantity

				if (newStock < 0 || newStock > 2147483647) {
					return {
						status: 409,
						message: 'Invalid stock adjustment',
					}
				}

				const updated = await tx.productVariant.update({
					where: { id },
					data: {
						stock: newStock,
					},
				})

				return {
					status: 200,
					previousStock: variant.stock,
					variant: updated,
				}
			},
			{
				isolationLevel: 'Serializable',
			},
		)

		if (!result.variant) {
			return res.status(result.status).json({
				success: false,
				message: result.message,
			})
		}

		res.json({
			success: true,
			message: 'Stock updated successfully',
			previousStock: result.previousStock,
			currentStock: result.variant.stock,
			data: result.variant,
		})
	} catch (error) {
		handleError(error, res, next)
	}
}
