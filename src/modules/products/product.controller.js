import { gallery } from '../../common/media.js'
import { withRatings } from './reviews.js'
import { publicFilter, publicInclude } from './catalog.js'
import { z } from 'zod'
import prisma from '../../config/db.js'
import {
	createProductSchema,
	productSchema,
	variantSchema,
	updateVariantSchema,
	productQuerySchema,
	updateProductSchema,
} from './product.validation.js'

const idSchema = z.coerce.number().int().positive().max(2147483647)

const handleError = (error, res, next) => {
	if (error instanceof z.ZodError) {
		return res.status(400).json({
			success: false,
			message: 'Validation failed',
			errors: error.issues,
		})
	}

	const errors = {
		P2002: [409, 'Slug or SKU already exists'],
		P2025: [404, 'Product not found'],
		P2003: [400, 'Invalid category'],
	}

	if (errors[error.code]) {
		const [status, message] = errors[error.code]
		return res.status(status).json({
			success: false,
			message,
		})
	}

	next(error)
}

// GET ALL PRODUCTS
export const getProducts = async (req, res, next) => {
	try {
		const { search, lang, categoryId, featured, inStock, sort, page, limit } =
			productQuerySchema.parse(req.query)

		const where = { ...publicFilter }

		// MULTILINGUAL SEARCH
		if (search) {
			const languages = lang ? [lang] : ['uz', 'en', 'ru']

			where.OR = languages.flatMap(language => [
				{
					name: {
						path: [language],
						string_contains: search,
						mode: 'insensitive',
					},
				},
				{
					description: {
						path: [language],
						string_contains: search,
						mode: 'insensitive',
					},
				},
			])
		}

		// CATEGORY
		if (categoryId) {
			where.categoryId = categoryId
		}

		// FEATURED
		if (featured !== undefined) {
			where.isFeatured = featured === 'true'
		}

		// STOCK
		if (inStock !== undefined) {
			const availableVariant = {
				isActive: true,
				stock: { gt: 0 },
			}

			where.variants =
				inStock === 'true'
					? { some: availableVariant }
					: { none: availableVariant }
		}

		// SORTING
		const direction = sort === 'oldest' ? 'asc' : 'desc'

		const [products, total] = await prisma.$transaction([
			prisma.product.findMany({
				where,
				include: publicInclude,
				skip: (page - 1) * limit,
				take: limit,
				orderBy: [{ createdAt: direction }, { id: direction }],
			}),
			prisma.product.count({ where }),
		])

		return res.json({
			success: true,
			data: await withRatings(products),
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

// GET SINGLE PRODUCT
export const getProduct = async (req, res, next) => {
	try {
		const slug = productSchema.shape.slug.parse(req.params.slug)

		const product = await prisma.product.findFirst({
			where: { slug, ...publicFilter },
			include: publicInclude,
		})

		if (!product) {
			return res.status(404).json({
				success: false,
				message: 'Product not found',
			})
		}

		res.json({ success: true, data: (await withRatings([product]))[0] })
	} catch (error) {
		handleError(error, res, next)
	}
}

// CREATE PRODUCT
export const createProduct = async (req, res, next) => {
	try {
		const { variants, images, ...data } = createProductSchema.parse(req.body)

		const product = await prisma.product.create({
			data: {
				...data,
				variants: {
					create: variants.map(variantData),
				},
				images: {
					create: images ?? [],
				},
			},
			include: {
				category: true,
				variants: { include: { images: gallery } },
				images: true,
			},
		})

		res.status(201).json({
			success: true,
			data: product,
		})
	} catch (error) {
		handleError(error, res, next)
	}
}

function variantData({ images, ...data }) {
	return images ? { ...data, images: { create: images } } : data
}

export const createVariant = async (req, res, next) => {
	try {
		const productId = idSchema.parse(req.params.id)
		const data = variantSchema.parse(req.body)
		const variant = await prisma.productVariant.create({
			include: { images: gallery },
			data: { ...variantData(data), product: { connect: { id: productId } } },
		})
		res.status(201).json({ success: true, data: variant })
	} catch (error) {
		handleError(error, res, next)
	}
}

export const updateVariant = async (req, res, next) => {
	try {
		const productId = idSchema.parse(req.params.id)
		const id = idSchema.parse(req.params.variantId)
		const data = updateVariantSchema.parse(req.body)

		const variant = await prisma.$transaction(async tx => {
			// Lock the row so concurrent partial edits validate against the latest prices.
			const [current] = await tx.$queryRaw`
				SELECT "price", "discountPrice" FROM "ProductVariant"
				WHERE "id" = ${id} AND "productId" = ${productId} FOR UPDATE
			`
			if (!current) return null

			const { price, discountPrice } = { ...current, ...data }
			if (discountPrice != null && Number(discountPrice) >= Number(price)) {
				throw new z.ZodError([{
					code: 'custom',
					path: ['discountPrice'],
					message: 'Discount price must be less than price',
				}])
			}
			return tx.productVariant.update({ where: { id, productId }, data, include: { images: gallery } })
		})

		if (!variant) {
			return res.status(404).json({ success: false, message: 'Variant not found' })
		}
		res.json({ success: true, data: variant })
	} catch (error) {
		handleError(error, res, next)
	}
}

// UPDATE PRODUCT
export const updateProduct = async (req, res, next) => {
	try {
		const id = idSchema.parse(req.params.id)
		const data = updateProductSchema.parse(req.body)

		const product = await prisma.product.update({
			where: { id },
			data,
		})

		res.json({ success: true, data: product })
	} catch (error) {
		handleError(error, res, next)
	}
}

// SOFT DELETE PRODUCT
export const deleteProduct = async (req, res, next) => {
	try {
		const id = idSchema.parse(req.params.id)

		await prisma.product.update({
			where: { id },
			data: { isActive: false },
		})

		res.json({
			success: true,
			message: 'Product deleted successfully',
		})
	} catch (error) {
		handleError(error, res, next)
	}
}
