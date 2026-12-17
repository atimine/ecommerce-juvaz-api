import { z } from 'zod'

export const idSchema = z.coerce.number().int().positive()

export const updateProfileSchema = z
	.object({
		firstName: z.string().trim().min(2).max(100).optional(),
		lastName: z.string().trim().min(2).max(100).optional(),
		phone: z
			.string()
			.regex(/^\+[1-9]\d{7,14}$/)
			.nullable()
			.optional(),
	})
	.strict()

export const addressSchema = z
	.object({
		country: z.string().trim().min(2).max(100),
		region: z.string().trim().min(2).max(100),
		city: z.string().trim().min(2).max(100),
		street: z.string().trim().min(3).max(300),
		postalCode: z.string().trim().max(20).nullable().optional(),
		isDefault: z.boolean().optional(),
	})
	.strict()

export const updateAddressSchema = addressSchema
	.omit({ isDefault: true })
	.partial()
	.extend({
		isDefault: z.literal(true).optional(),
	})
	.strict()
