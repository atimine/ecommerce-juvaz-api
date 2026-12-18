import { z } from 'zod'
import { localizedString } from '../../common/validators/localization.js'
import prisma from '../../config/db.js'

export const schema = z.object({
	name: localizedString,
	slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
	description: localizedString.optional(),
	image: z.string().optional(),
	parentId: z.number().int().positive().nullable().optional(),
	isActive: z.boolean().optional(),
})

export const updateCategorySchema = schema.omit({ parentId: true }).partial().strict()

const handleError = (error, res, next) => {
	if (error instanceof z.ZodError) {
		return res.status(400).json({
			success: false,
			errors: error.issues,
		})
	}

	const errors = {
		P2002: [409, 'Category slug already exists'],
		P2025: [404, 'Category not found'],
		P2003: [400, 'Invalid parent category'],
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

// GET ALL
export const getCategories = async (req, res, next) => {
	try {
		const categories = await prisma.category.findMany({
			where: { isActive: true },
			orderBy: { createdAt: 'desc' },
		})

		res.json({ success: true, data: categories })
	} catch (error) {
		next(error)
	}
}

// GET ONE
export const getCategory = async (req, res, next) => {
	try {
		const id = z.coerce.number().int().positive().parse(req.params.id)

		const category = await prisma.category.findFirst({
			where: { id, isActive: true },
		})

		if (!category) {
			return res.status(404).json({
				success: false,
				message: 'Category not found',
			})
		}

		res.json({ success: true, data: category })
	} catch (error) {
		handleError(error, res, next)
	}
}

// CREATE
export const createCategory = async (req, res, next) => {
	try {
		const data = schema.parse(req.body)
		const category = await prisma.category.create({ data })

		res.status(201).json({
			success: true,
			data: category,
		})
	} catch (error) {
		handleError(error, res, next)
	}
}

// UPDATE
export const updateCategory = async (req, res, next) => {
	try {
		const id = z.coerce.number().int().positive().parse(req.params.id)
		const data = updateCategorySchema.parse(req.body)

		const category = await prisma.category.update({
			where: { id },
			data,
		})

		res.json({ success: true, data: category })
	} catch (error) {
		handleError(error, res, next)
	}
}

// DELETE (SOFT DELETE)
export const deleteCategory = async (req, res, next) => {
	try {
		const id = z.coerce.number().int().positive().parse(req.params.id)

		await prisma.category.update({
			where: { id },
			data: { isActive: false },
		})

		res.json({
			success: true,
			message: 'Category deleted successfully',
		})
	} catch (error) {
		handleError(error, res, next)
	}
}
