import { Router } from 'express'
import db from '../../config/db.js'
import { authenticate, authorize } from '../../common/middlewares/auth.middleware.js'
import { endpoint, id, paging } from '../../common/endpoint.js'
import { publicFilter, publicInclude } from '../products/catalog.js'
import { withRatings } from '../products/reviews.js'

const router = Router()
router.use(authenticate, authorize('CUSTOMER'))

const visible = userId => ({ userId, product: publicFilter })
const orderBy = [{ createdAt: 'desc' }, { productId: 'desc' }]

router.get('/', endpoint(async req => {
	const { page, limit } = paging.parse(req.query)
	const where = visible(req.user.id)
	const [items, total] = await db.$transaction([
		db.wishlistItem.findMany({
			where, orderBy, skip: (page - 1) * limit, take: limit,
			select: { createdAt: true, product: { include: publicInclude } },
		}),
		db.wishlistItem.count({ where }),
	])
	return {
		data: await withRatings(items.map(item => ({ ...item.product, savedAt: item.createdAt }))),
		pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
	}
}))

router.get('/ids', endpoint(async req => {
	const items = await db.wishlistItem.findMany({
		where: visible(req.user.id), orderBy, select: { productId: true },
	})
	return { data: items.map(item => item.productId) }
}))

router.put('/:productId', endpoint(async req => {
	const productId = id.parse(req.params.productId)
	await db.product.findFirstOrThrow({ where: { id: productId, ...publicFilter }, select: { id: true } })
	await db.wishlistItem.createMany({ data: [{ userId: req.user.id, productId }], skipDuplicates: true })
	return { data: { productId, saved: true } }
}))

router.delete('/:productId', endpoint(async req => {
	const productId = id.parse(req.params.productId)
	await db.wishlistItem.deleteMany({ where: { userId: req.user.id, productId } })
	return { data: { productId, saved: false } }
}))

router.delete('/', endpoint(async req => ({
	data: await db.wishlistItem.deleteMany({ where: { userId: req.user.id } }),
})))

export default router
