import { z } from 'zod'

export const idSchema = z.coerce.number().int().positive()

export const quantitySchema = z.number().int().min(1).max(100)

export const addItemSchema = z
	.object({
		variantId: z.number().int().positive(),
		quantity: quantitySchema.default(1),
	})
	.strict()

export const updateItemSchema = z
	.object({
		quantity: quantitySchema,
	})
	.strict()
