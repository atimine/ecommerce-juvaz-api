import { z } from 'zod'

export const idSchema = z.coerce.number().int().positive()

const name = z.string().trim().min(2).max(100)
const fullName = z.string().trim().max(201).refine(value => {
	const [first, ...rest] = value.split(/\s+/)
	return name.safeParse(first).success && name.safeParse(rest.join(' ')).success
}, 'Enter a first and last name')

export const updateProfileSchema = z
	.object({
		fullName: fullName.optional(),
		firstName: name.optional(),
		lastName: name.optional(),
		email: z.union([z.string().trim().toLowerCase().email().max(254), z.literal('')]).nullable().optional(),
		gender: z.enum(['MALE', 'FEMALE']).nullable().optional(),
		address: z.string().trim().max(500).nullable().optional(),
		latitude: z.number().min(-90).max(90).nullable().optional(),
		longitude: z.number().min(-180).max(180).nullable().optional(),
	})
	.strict()
	.refine(data => Object.keys(data).length > 0, 'Provide at least one field')
	.refine(data => !data.fullName || (!data.firstName && !data.lastName), 'Use fullName or separate names')
	.refine(data => typeof data.latitude === typeof data.longitude, 'Send both coordinates or clear both with null')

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
