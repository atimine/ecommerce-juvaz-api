import { z } from 'zod'

export const idSchema = z.coerce.number().int().positive()

export const checkoutSchema = z
	.object({
		addressId: z.number().int().positive(),
		customerPhone: z.string().regex(/^\+[1-9]\d{7,14}$/),
		note: z.string().trim().max(500).optional(),
		lang: z.enum(['uz', 'en', 'ru']).default('uz'),
	})
	.strict()

export const orderQuerySchema = z.object({
	page: z.coerce.number().int().min(1).max(100000).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
})

export const orderStatusSchema = z.enum([
	'PENDING',
	'CONFIRMED',
	'PROCESSING',
	'SHIPPED',
	'DELIVERED',
	'CANCELLED',
])

export const updateOrderStatusSchema = z
	.object({
		status: orderStatusSchema,
	})
	.strict()

export const adminOrderQuerySchema = orderQuerySchema.extend({
	status: orderStatusSchema.optional(),
	paymentStatus: z.enum(['PENDING', 'PAID', 'FAILED', 'REFUNDED']).optional(),
})
