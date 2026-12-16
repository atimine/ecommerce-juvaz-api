import { z } from 'zod'
import prisma from '../../config/db.js'
import {
	createProductSchema,
	updateProductSchema,
} from './product.validation.js'

const idSchema = z.coerce.number().int().positive()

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
		const page = idSchema.parse(req.query.page ?? 1)
		const limit = Math.min(idSchema.parse(req.query.limit ?? 20), 100)

		const products = await prisma.product.findMany({
			where: publicFilter,
			include: publicInclude,
			skip: (page - 1) * limit,
			take: limit,
			orderBy: { createdAt: 'desc' },
		})

		const total = await prisma.product.count({
			where: publicFilter,
		})

		res.json({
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
		const id = idSchema.parse(req.params.id)

		const product = await prisma.product.findFirst({
			where: { id, ...publicFilter },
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
