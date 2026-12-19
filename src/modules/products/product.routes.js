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
	deleteProductImage,
	getProduct,
	getProducts,
	updateProduct,
	updateProductImage,
	uploadProductImage,
} from './product.controller.js'

const router = Router()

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
router.post(
	'/:id/images',
	authenticate,
	authorize('ADMIN'),
	upload.single('image'),
	uploadProductImage,
)

router.patch('/:id', authenticate, authorize('ADMIN'), updateProduct)
router.patch(
	'/:id/images/:imageId',
	authenticate,
	authorize('ADMIN'),
	updateProductImage,
)
router.delete(
	'/:id/images/:imageId',
	authenticate,
	authorize('ADMIN'),
	deleteProductImage,
)

router.delete('/:id', authenticate, authorize('ADMIN'), deleteProduct)

export default router
