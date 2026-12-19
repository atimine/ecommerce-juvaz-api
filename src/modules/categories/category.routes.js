import { Router } from 'express'

import {
	createCategory,
	deleteCategory,
	getCategories,
	getCategory,
	updateCategory,
} from './category.controller.js'

import {
	authenticate,
	authorize,
} from '../../common/middlewares/auth.middleware.js'

const router = Router()

router.get('/', getCategories)
router.get('/:slug', getCategory)

router.post('/', authenticate, authorize('ADMIN'), createCategory)
router.patch('/:id', authenticate, authorize('ADMIN'), updateCategory)
router.delete('/:id', authenticate, authorize('ADMIN'), deleteCategory)

export default router
