import { z } from 'zod'
import prisma from '../../config/db.js'

import {
	adminOrderQuerySchema,
	checkoutSchema,
	idSchema,
	orderQuerySchema,
	updateOrderStatusSchema,
} from './order.validation.js'

class OrderError extends Error {
	constructor(status, message) {
		super(message)
		this.status = status
	}
}

const handleError = (error, res, next) => {
	if (error instanceof z.ZodError) {
		return res.status(400).json({
			success: false,
			message: 'Validation failed',
			errors: error.issues,
		})
	}

	if (error instanceof OrderError) {
		return res.status(error.status).json({
			success: false,
			message: error.message,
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

// MULTILINGUAL SNAPSHOT
const translate = (value, lang) => {
	if (typeof value === 'string') return value

	return value?.[lang] ?? value?.uz ?? value?.en ?? value?.ru ?? 'Unknown'
}

// CHECKOUT
export const checkout = async (req, res, next) => {
	try {
		const data = checkoutSchema.parse(req.body)
		const userId = req.user.id

		const order = await prisma.$transaction(
			async tx => {
				const address = await tx.address.findFirst({
					where: {
						id: data.addressId,
						userId,
					},
				})

				if (!address) {
					throw new OrderError(404, 'Address not found')
				}

				const cart = await tx.cart.findUnique({
					where: { userId },
					include: {
						items: {
							orderBy: { variantId: 'asc' },
							include: {
								variant: {
									include: {
										product: {
											include: { category: true },
										},
									},
								},
							},
						},
					},
				})

				if (!cart?.items.length) {
					throw new OrderError(400, 'Cart is empty')
				}

				let subtotal = cart.items[0].variant.price.mul(0)
				const orderItems = []

				for (const item of cart.items) {
					const variant = item.variant

					const productName = translate(variant.product.name, data.lang)

					if (
						!variant.isActive ||
						!variant.product.isActive ||
						!variant.product.category.isActive ||
						item.quantity < 1 ||
						item.quantity > 100 ||
						variant.stock < item.quantity
					) {
						throw new OrderError(409, `Product unavailable: ${productName}`)
					}

					const unitPrice = variant.discountPrice ?? variant.price
					const total = unitPrice.mul(item.quantity)

					subtotal = subtotal.plus(total)

					// ATOMIC STOCK DEDUCTION
					const updated = await tx.productVariant.updateMany({
						where: {
							id: variant.id,
							isActive: true,
							stock: { gte: item.quantity },
						},
						data: {
							stock: { decrement: item.quantity },
						},
					})

					if (!updated.count) {
						throw new OrderError(409, 'Insufficient stock')
					}

					orderItems.push({
						variantId: variant.id,
						productName,
						variantName: translate(variant.name, data.lang),
						sku: variant.sku,
						quantity: item.quantity,
						unitPrice,
						total,
					})
				}

				if (subtotal.gt('999999999999.99')) {
					throw new OrderError(400, 'Order total exceeds limit')
				}

				const order = await tx.order.create({
					data: {
						userId,
						customerName: `${req.user.firstName} ${req.user.lastName}`,
						customerEmail: req.user.email,
						customerPhone: data.customerPhone,

						shippingAddress: {
							country: address.country,
							region: address.region,
							city: address.city,
							street: address.street,
							postalCode: address.postalCode,
						},

						note: data.note,
						status: 'PENDING',
						paymentStatus: 'PENDING',
						paymentMethod: 'CASH_ON_DELIVERY',

						currency: 'UZS',
						subtotal,
						deliveryFee: 0,
						discount: 0,
						total: subtotal,

						items: {
							create: orderItems,
						},
					},
					include: { items: true },
				})

				// CLEAR CART AFTER SUCCESSFUL CHECKOUT
				await tx.cartItem.deleteMany({
					where: { cartId: cart.id },
				})

				return order
			},
			{
				isolationLevel: 'Serializable',
			},
		)

		return res.status(201).json({
			success: true,
			message: 'Order created successfully',
			data: order,
		})
	} catch (error) {
		handleError(error, res, next)
	}
}

// GET MY ORDERS
export const getMyOrders = async (req, res, next) => {
	try {
		const { page, limit } = orderQuerySchema.parse(req.query)

		const where = { userId: req.user.id }

		const [orders, total] = await prisma.$transaction([
			prisma.order.findMany({
				where,
				include: { items: true },
				orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
				skip: (page - 1) * limit,
				take: limit,
			}),
			prisma.order.count({ where }),
		])

		res.json({
			success: true,
			data: orders,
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

// GET SINGLE ORDER
export const getMyOrder = async (req, res, next) => {
	try {
		const id = idSchema.parse(req.params.id)

		const order = await prisma.order.findFirst({
			where: {
				id,
				userId: req.user.id,
			},
			include: { items: true },
		})

		if (!order) {
			throw new OrderError(404, 'Order not found')
		}

		res.json({
			success: true,
			data: order,
		})
	} catch (error) {
		handleError(error, res, next)
	}
}

// ALLOWED STATUS TRANSITIONS
const statusTransitions = {
	PENDING: ['CONFIRMED', 'CANCELLED'],
	CONFIRMED: ['PROCESSING', 'CANCELLED'],
	PROCESSING: ['SHIPPED', 'CANCELLED'],
	SHIPPED: ['DELIVERED'],
	DELIVERED: [],
	CANCELLED: [],
}

// Couriers need delivery details, but not a customer's email or account ID.
const dashboardOrderFields = role => ({
	include: { items: true },
	...(role === 'COURIER' && { omit: { customerEmail: true, userId: true } }),
})

// GET ALL ORDERS (ADMIN)
export const getAdminOrders = async (req, res, next) => {
	try {
		const { page, limit, status, paymentStatus } = adminOrderQuerySchema.parse(
			req.query,
		)

		const where = {}

		if (status) where.status = status
		if (paymentStatus) where.paymentStatus = paymentStatus

		const [orders, total] = await prisma.$transaction([
			prisma.order.findMany({
				where,
				...dashboardOrderFields(req.user.role),
				orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
				skip: (page - 1) * limit,
				take: limit,
			}),
			prisma.order.count({ where }),
		])

		res.json({
			success: true,
			data: orders,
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

// GET SINGLE ORDER (ADMIN)
export const getAdminOrder = async (req, res, next) => {
	try {
		const id = idSchema.parse(req.params.id)

		const order = await prisma.order.findUnique({
			where: { id },
			...dashboardOrderFields(req.user.role),
		})

		if (!order) {
			throw new OrderError(404, 'Order not found')
		}

		res.json({ success: true, data: order })
	} catch (error) {
		handleError(error, res, next)
	}
}

// SHARED STATUS UPDATE LOGIC
const changeOrderStatus = async (id, status, userId = null) => {
	return prisma.$transaction(
		async tx => {
			const order = await tx.order.findFirst({
				where: {
					id,
					...(userId !== null ? { userId } : {}),
				},
				include: {
					items: {
						orderBy: { variantId: 'asc' },
					},
				},
			})

			if (!order) {
				throw new OrderError(404, 'Order not found')
			}

			if (order.status === status) return order

			// CUSTOMERS CAN CANCEL ONLY PENDING ORDERS
			if (
				userId !== null &&
				(status !== 'CANCELLED' || order.status !== 'PENDING')
			) {
				throw new OrderError(409, 'Only pending orders can be cancelled')
			}

			if (!statusTransitions[order.status]?.includes(status)) {
				throw new OrderError(
					409,
					`Cannot change status from ${order.status} to ${status}`,
				)
			}

			// RESTORE STOCK ON CANCELLATION
			if (status === 'CANCELLED') {
				if (order.paymentStatus === 'PAID') {
					throw new OrderError(
						409,
						'Paid orders must be refunded before cancellation',
					)
				}

				for (const item of order.items) {
					if (item.variantId === null) {
						throw new OrderError(409, 'Cannot restore stock: variant missing')
					}

					const restored = await tx.productVariant.updateMany({
						where: { id: item.variantId },
						data: {
							stock: { increment: item.quantity },
						},
					})

					if (!restored.count) {
						throw new OrderError(409, 'Stock restoration failed')
					}
				}
			}

			return tx.order.update({
				where: { id },
				data: { status },
				include: { items: true },
			})
		},
		{
			isolationLevel: 'Serializable',
		},
	)
}

// UPDATE ORDER STATUS (ADMIN)
export const updateOrderStatus = async (req, res, next) => {
	try {
		const id = idSchema.parse(req.params.id)
		const { status } = updateOrderStatusSchema.parse(req.body)

		const order = await changeOrderStatus(id, status)

		res.json({
			success: true,
			message: 'Order status updated',
			data: order,
		})
	} catch (error) {
		handleError(error, res, next)
	}
}

// CANCEL ORDER (CUSTOMER)
export const cancelOrder = async (req, res, next) => {
	try {
		const id = idSchema.parse(req.params.id)

		const order = await changeOrderStatus(id, 'CANCELLED', req.user.id)

		res.json({
			success: true,
			message: 'Order cancelled',
			data: order,
		})
	} catch (error) {
		handleError(error, res, next)
	}
}
