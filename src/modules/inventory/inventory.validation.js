import { z } from 'zod'

export const idSchema = z.coerce.number().int().positive()

export const inventoryQuerySchema = z.object({
	lowStock: z.enum(['true', 'false']).optional(),
	threshold: z.coerce.number().int().min(0).default(10),
	productId: idSchema.optional(),
	page: z.coerce.number().int().min(1).max(100000).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
})

export const adjustStockSchema = z
	.object({
		quantity: z.number().int().min(1).max(1000000),
		type: z.enum(['INCREASE', 'DECREASE']),
	})
	.strict()
