import { gallery } from '../../common/media.js'
import { z } from 'zod'
import prisma from '../../config/db.js'
import { addItemSchema, idSchema, updateItemSchema } from './cart.validation.js'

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

const isAvailable = (variant, quantity) => {
	return (
		variant.isActive &&
		variant.product.isActive &&
		variant.product.category.isActive &&
		variant.stock >= quantity
	)
}

// GET CART
export const getCart = async (req, res, next) => {
	try {
		const cart = await prisma.cart.findUnique({
			where: { userId: req.user.id },
			include: {
				items: {
					include: {
						variant: {
							include: {
								images: { ...gallery, take: 1 },
								product: {
									include: {
										category: true,
										images: {
											orderBy: [{ isPrimary: 'desc' }, { position: 'asc' }],
											take: 1,
										},
									},
								},
							},
						},
					},
				},
			},
		})

		let subtotal = null

		const items = (cart?.items ?? []).map(item => {
			const price = item.variant.discountPrice ?? item.variant.price
			const total = price.mul(item.quantity)
			const available = isAvailable(item.variant, item.quantity)

			if (available) {
				subtotal = subtotal ? subtotal.plus(total) : total
			}

			return {
				...item,
				available,
				unitPrice: price.toFixed(2),
				total: total.toFixed(2),
			}
		})

		res.json({
			success: true,
			data: {
				id: cart?.id ?? null,
				items,
				totalItems: items.reduce((sum, item) => sum + item.quantity, 0),
				subtotal: subtotal?.toFixed(2) ?? '0.00',
			},
		})
	} catch (error) {
		handleError(error, res, next)
	}
}

// ADD ITEM
export const addItem = async (req, res, next) => {
	try {
		const { variantId, quantity } = addItemSchema.parse(req.body)

		const result = await prisma.$transaction(
			async tx => {
				const variant = await tx.productVariant.findUnique({
					where: { id: variantId },
					include: {
						product: {
							include: { category: true },
						},
					},
				})

				if (!variant) {
					return { status: 404, message: 'Variant not found' }
				}

				const cart = await tx.cart.upsert({
					where: { userId: req.user.id },
					update: {},
					create: { userId: req.user.id },
				})

				const existing = await tx.cartItem.findUnique({
					where: {
						cartId_variantId: {
							cartId: cart.id,
							variantId,
						},
					},
				})

				const newQuantity = (existing?.quantity ?? 0) + quantity

				if (newQuantity > 100 || !isAvailable(variant, newQuantity)) {
					return {
						status: 409,
						message: 'Product unavailable or insufficient stock',
					}
				}

				const item = await tx.cartItem.upsert({
					where: {
						cartId_variantId: {
							cartId: cart.id,
							variantId,
						},
					},
					update: { quantity: newQuantity },
					create: {
						cartId: cart.id,
						variantId,
						quantity,
					},
				})

				return { status: existing ? 200 : 201, item }
			},
			{
				isolationLevel: 'Serializable',
			},
		)

		res.status(result.status).json({
			success: !!result.item,
			...(result.item ? { data: result.item } : { message: result.message }),
		})
	} catch (error) {
		handleError(error, res, next)
	}
}

// UPDATE QUANTITY
export const updateItem = async (req, res, next) => {
	try {
		const id = idSchema.parse(req.params.id)
		const { quantity } = updateItemSchema.parse(req.body)

		const result = await prisma.$transaction(
			async tx => {
				const item = await tx.cartItem.findFirst({
					where: {
						id,
						cart: { userId: req.user.id },
					},
					include: {
						variant: {
							include: {
								product: {
									include: { category: true },
								},
							},
						},
					},
				})

				if (!item) {
					return { status: 404, message: 'Cart item not found' }
				}

				if (!isAvailable(item.variant, quantity)) {
					return {
						status: 409,
						message: 'Product unavailable or insufficient stock',
					}
				}

				const updated = await tx.cartItem.update({
					where: { id },
					data: { quantity },
				})

				return { status: 200, item: updated }
			},
			{
				isolationLevel: 'Serializable',
			},
		)

		res.status(result.status).json({
			success: !!result.item,
			...(result.item ? { data: result.item } : { message: result.message }),
		})
	} catch (error) {
		handleError(error, res, next)
	}
}

// REMOVE ITEM
export const removeItem = async (req, res, next) => {
	try {
		const id = idSchema.parse(req.params.id)

		const result = await prisma.cartItem.deleteMany({
			where: {
				id,
				cart: { userId: req.user.id },
			},
		})

		if (!result.count) {
			return res.status(404).json({
				success: false,
				message: 'Cart item not found',
			})
		}

		res.json({
			success: true,
			message: 'Item removed',
		})
	} catch (error) {
		handleError(error, res, next)
	}
}

// CLEAR CART
export const clearCart = async (req, res, next) => {
	try {
		await prisma.cartItem.deleteMany({
			where: {
				cart: { userId: req.user.id },
			},
		})

		res.json({
			success: true,
			message: 'Cart cleared',
		})
	} catch (error) {
		handleError(error, res, next)
	}
}
