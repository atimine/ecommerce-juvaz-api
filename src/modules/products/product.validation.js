import { z } from 'zod'
import { localizedString } from '../../common/validators/localization.js'

const priceSchema = z
	.number()
	.positive()
	.max(999999999999.99)
	.refine(n => Number(n.toFixed(2)) === n, {
		message: 'Price must have at most 2 decimal places',
	})

// PRODUCT IMAGE
export const imageSchema = z.object({
	url: z.string().url(),
	alt: localizedString.optional(),
	position: z.number().int().min(0).default(0),
	isPrimary: z.boolean().default(false),
})

// CREATE VARIANT
export const variantSchema = z
	.object({
		name: localizedString,
		sku: z.string().trim().min(1),
		images: z.array(imageSchema).refine(images => images.filter(i => i.isPrimary).length <= 1, 'Only one primary image').optional(),
		price: priceSchema,
		discountPrice: priceSchema.nullable().optional(),
		stock: z.number().int().min(0).max(2147483647).default(0),
		isActive: z.boolean().optional(),
	})
	.refine(v => v.discountPrice == null || v.discountPrice < v.price, {
		message: 'Discount price must be less than price',
		path: ['discountPrice'],
	})

// UPDATE VARIANT
export const updateVariantSchema = z
	.object({
		name: localizedString.optional(),
		sku: z.string().trim().min(1).optional(),
		price: priceSchema.optional(),
		discountPrice: priceSchema.nullable().optional(),
		stock: z.number().int().min(0).max(2147483647).optional(),
		isActive: z.boolean().optional(),
	})
	.strict()
	.refine(data => Object.keys(data).length > 0, 'Provide at least one field')

// PRODUCT
export const productSchema = z.object({
	name: localizedString,
	slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
	description: localizedString.optional(),
	categoryId: z.number().int().positive(),
	isActive: z.boolean().optional(),
	isFeatured: z.boolean().optional(),
})

// CREATE PRODUCT
export const createProductSchema = productSchema.extend({
	variants: z.array(variantSchema).min(1),
	images: z.array(imageSchema).optional(),
})

export const productQuerySchema = z.object({
	search: z.string().trim().min(1).max(150).optional(),
	lang: z.enum(['uz', 'en', 'ru']).optional(),
	categoryId: z.coerce.number().int().positive().optional(),
	featured: z.enum(['true', 'false']).optional(),
	inStock: z.enum(['true', 'false']).optional(),
	sort: z.enum(['newest', 'oldest']).default('newest'),
	page: z.coerce.number().int().min(1).max(100000).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
})

export const updateImageSchema = z
	.object({
		alt: localizedString.optional(),
		position: z.number().int().min(0).optional(),
		isPrimary: z.boolean().optional(),
	})
	.strict()

// UPDATE PRODUCT
export const updateProductSchema = productSchema.partial().strict()
