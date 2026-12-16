import { z } from 'zod'

const priceSchema = z
	.number()
	.positive()
	.max(999999999999.99)
	.refine(n => Number(n.toFixed(2)) === n)

export const variantSchema = z
	.object({
		name: z.string().min(1).default('Default'),
		sku: z.string().min(1),
		price: priceSchema,
		discountPrice: priceSchema.nullable().optional(),
		stock: z.number().int().min(0).default(0),
		isActive: z.boolean().optional(),
	})
	.refine(v => v.discountPrice == null || v.discountPrice < v.price, {
		message: 'Discount price must be less than price',
	})

export const productSchema = z.object({
	name: z.string().trim().min(2),
	slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
	description: z.string().optional(),
	categoryId: z.number().int().positive(),
	isActive: z.boolean().optional(),
	isFeatured: z.boolean().optional(),
})

export const createProductSchema = productSchema.extend({
	variants: z.array(variantSchema).min(1),
	images: z
		.array(
			z.object({
				url: z.string().url(),
				alt: z.string().optional(),
				position: z.number().int().min(0).default(0),
				isPrimary: z.boolean().default(false),
			}),
		)
		.optional(),
})

export const updateProductSchema = productSchema.partial().strict()
