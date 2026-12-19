import { Router } from 'express'

import {
	authenticate,
	authorize,
} from '../../common/middlewares/auth.middleware.js'
import { upload } from '../../common/middlewares/upload.middleware.js'
import {
	createProduct,
	createVariant,
	updateVariant,
	deleteProduct,
	getProduct,
	getProducts,
	updateProduct,
} from './product.controller.js'

import { uploadProductImage, updateProductImage, deleteProductImage } from './gallery.js'
import { getReviews, createReview, updateReview, deleteReview } from './reviews.js'

const router = Router()

const customer = authorize('CUSTOMER')
router.get('/:slug/reviews', getReviews)
router.post('/:slug/reviews', authenticate, customer, createReview)
router.patch('/:slug/reviews/:reviewId', authenticate, customer, updateReview)
router.delete('/:slug/reviews/:reviewId', authenticate, customer, deleteReview)

for (const path of ['/:id/images', '/:id/variants/:variantId/images']) {
	router.post(path, authenticate, authorize('ADMIN'), upload.single('image'), uploadProductImage)
	router.patch(path + '/:imageId', authenticate, authorize('ADMIN'), updateProductImage)
	router.delete(path + '/:imageId', authenticate, authorize('ADMIN'), deleteProductImage)
}

router.get('/', getProducts)
router.get('/:slug', getProduct)

router.post('/', authenticate, authorize('ADMIN'), createProduct)
router.post('/:id/variants', authenticate, authorize('ADMIN'), createVariant)
router.patch(
	'/:id/variants/:variantId',
	authenticate,
	authorize('ADMIN'),
	updateVariant,
)
router.patch('/:id', authenticate, authorize('ADMIN'), updateProduct)
router.delete('/:id', authenticate, authorize('ADMIN'), deleteProduct)

export default router
