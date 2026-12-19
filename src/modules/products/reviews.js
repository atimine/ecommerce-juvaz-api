import { z } from 'zod'
import db from '../../config/db.js'
import { endpoint, id, paging } from '../../common/endpoint.js'
import { productSchema } from './product.validation.js'

export const reviewSchema = z.strictObject({
	rating: z.number().int().min(1).max(5),
	comment: z.string().trim().min(1).max(2000).nullable().optional(),
})
export const editReviewSchema = reviewSchema.partial().refine(data => Object.keys(data).length > 0)
export const reviewQuery = paging.extend({ productId: id.optional() })
const select = {
	id: true, productId: true, rating: true, comment: true, createdAt: true, updatedAt: true,
	user: { select: { firstName: true } },
}

export async function withRatings(products) {
	const ids = products.map(p => p.id).filter(Number.isInteger)
	if (!ids.length) return products
	const rows = await db.review.groupBy({
		by: ['productId'], where: { productId: { in: ids } }, _avg: { rating: true }, _count: true,
	})
	const stats = new Map(rows.map(row => [row.productId, row]))
	return products.map(product => {
		const row = stats.get(product.id)
		return { ...product, reviewCount: row?._count ?? 0, averageRating: row ? Number(row._avg.rating.toFixed(2)) : null }
	})
}

async function activeProduct(req) {
	const slug = productSchema.shape.slug.parse(req.params.slug)
	return db.product.findFirstOrThrow({
		where: { slug, isActive: true, category: { isActive: true } }, select: { id: true },
	})
}

async function list(where, { page, limit }, fields) {
	const [data, total] = await db.$transaction([
		db.review.findMany({ where, select: fields, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
			skip: (page - 1) * limit, take: limit }),
		db.review.count({ where }),
	])
	return { data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } }
}

export const getReviews = endpoint(async req => {
	const product = await activeProduct(req)
	return list({ productId: product.id }, paging.parse(req.query), select)
})

export const createReview = endpoint(async req => {
	const product = await activeProduct(req)
	const data = { ...reviewSchema.parse(req.body), userId: req.user.id, productId: product.id }
	return { data: await db.review.create({ data, select }) }
}, 201)

async function ownedReview(req) {
	const product = await activeProduct(req)
	return { id: id.parse(req.params.reviewId), userId: req.user.id, productId: product.id }
}

export const updateReview = endpoint(async req => ({
	data: await db.review.update({ where: await ownedReview(req), data: editReviewSchema.parse(req.body), select }),
}))

export const deleteReview = endpoint(async req => ({
	data: await db.review.delete({ where: await ownedReview(req), select: { id: true } }),
}))

export const adminReviews = endpoint(req => {
	const { productId, ...page } = reviewQuery.parse(req.query)
	return list(productId ? { productId } : {}, page, { ...select, userId: true, product: { select: { name: true, slug: true } } })
})

export const removeReview = endpoint(async req => ({
	data: await db.review.delete({ where: { id: id.parse(req.params.id) }, select: { id: true } }),
}))
