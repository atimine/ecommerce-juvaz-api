import { randomUUID } from 'node:crypto'
import { mkdir, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { z } from 'zod'
import prisma from '../../config/db.js'
import {
	createProductSchema,
	productSchema,
	variantSchema,
	updateVariantSchema,
	productQuerySchema,
	updateImageSchema,
	updateProductSchema,
} from './product.validation.js'

const idSchema = z.coerce.number().int().positive().max(2147483647)

const publicFilter = {
	isActive: true,
	category: { isActive: true },
}

const publicInclude = {
	category: true,
	variants: {
		where: { isActive: true },
	},
	images: {
		orderBy: { position: 'asc' },
	},
}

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
			data: products,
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

		res.json({ success: true, data: product })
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
					create: variants,
				},
				images: {
					create: images ?? [],
				},
			},
			include: {
				category: true,
				variants: true,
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

export const createVariant = async (req, res, next) => {
	try {
		const productId = idSchema.parse(req.params.id)
		const data = variantSchema.parse(req.body)
		const variant = await prisma.productVariant.create({
			data: { ...data, product: { connect: { id: productId } } },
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
			return tx.productVariant.update({ where: { id, productId }, data })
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

export const uploadProductImage = async (req, res, next) => {
	try {
		const productId = idSchema.parse(req.params.id)

		if (!req.file) {
			return res.status(400).json({
				success: false,
				message: 'Image is required',
			})
		}

		const product = await prisma.product.findUnique({
			where: { id: productId },
		})

		if (!product) {
			return res.status(404).json({
				success: false,
				message: 'Product not found',
			})
		}

		let buffer

		try {
			const image = sharp(req.file.buffer, {
				limitInputPixels: 20000000,
			})

			const metadata = await image.metadata()

			if (!['jpeg', 'png', 'webp'].includes(metadata.format)) {
				throw new Error('Unsupported format')
			}

			buffer = await image
				.rotate()
				.resize({
					width: 1200,
					height: 1200,
					fit: 'inside',
					withoutEnlargement: true,
				})
				.webp({ quality: 85 })
				.toBuffer()
		} catch {
			return res.status(400).json({
				success: false,
				message: 'Invalid or unsupported image',
			})
		}

		const folder = path.resolve('uploads/products')
		const filename = `${randomUUID()}.webp`
		const filepath = path.join(folder, filename)

		await mkdir(folder, { recursive: true })
		await writeFile(filepath, buffer, { flag: 'wx' })

		let image

		try {
			image = await prisma.productImage.create({
				data: {
					productId,
					url: `/uploads/products/${filename}`,
				},
			})
		} catch (error) {
			await unlink(filepath).catch(console.error)
			throw error
		}

		return res.status(201).json({
			success: true,
			data: image,
		})
	} catch (error) {
		handleError(error, res, next)
	}
}

// UPDATE IMAGE
export const updateProductImage = async (req, res, next) => {
	try {
		const productId = idSchema.parse(req.params.id)
		const id = idSchema.parse(req.params.imageId)
		const data = updateImageSchema.parse(req.body)

		const image = await prisma.$transaction(
			async tx => {
				const existing = await tx.productImage.findFirst({
					where: { id, productId },
				})

				if (!existing) return null

				if (data.isPrimary === true) {
					await tx.productImage.updateMany({
						where: { productId, isPrimary: true },
						data: { isPrimary: false },
					})
				}

				return tx.productImage.update({
					where: { id, productId },
					data,
				})
			},
			{
				isolationLevel: 'Serializable',
			},
		)

		if (!image) {
			return res.status(404).json({
				success: false,
				message: 'Image not found',
			})
		}

		return res.json({
			success: true,
			data: image,
		})
	} catch (error) {
		if (error.code === 'P2034') {
			return res.status(409).json({
				success: false,
				message: 'Concurrent update. Please retry.',
			})
		}

		handleError(error, res, next)
	}
}

// DELETE IMAGE
export const deleteProductImage = async (req, res, next) => {
	try {
		const productId = idSchema.parse(req.params.id)
		const id = idSchema.parse(req.params.imageId)

		const image = await prisma.productImage.delete({
			where: { id, productId },
		})

		// Delete only locally generated image files
		if (/^\/uploads\/products\/[a-f0-9-]{36}\.webp$/i.test(image.url)) {
			const filepath = path.resolve(
				'uploads/products',
				path.basename(image.url),
			)

			await unlink(filepath).catch(error => {
				if (error.code !== 'ENOENT') {
					console.error(error)
				}
			})
		}

		return res.json({
			success: true,
			message: 'Image deleted successfully',
		})
	} catch (error) {
		if (error.code === 'P2025') {
			return res.status(404).json({
				success: false,
				message: 'Image not found',
			})
		}

		handleError(error, res, next)
	}
}
