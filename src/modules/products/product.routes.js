import { Router } from 'express'

import {
	createProduct,
	deleteProduct,
	getProduct,
	getProducts,
	updateProduct,
} from './product.controller.js'

import {
	authenticate,
	authorize,
} from '../../common/middlewares/auth.middleware.js'

const router = Router()

router.get('/', getProducts)
router.get('/:id', getProduct)

router.post('/', authenticate, authorize('ADMIN'), createProduct)
router.patch('/:id', authenticate, authorize('ADMIN'), updateProduct)
router.delete('/:id', authenticate, authorize('ADMIN'), deleteProduct)

export default router
