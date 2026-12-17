import { Router } from 'express'

import {
	adjustStock,
	getInventory,
	getInventorySummary,
} from './inventory.controller.js'

import {
	authenticate,
	authorize,
} from '../../common/middlewares/auth.middleware.js'

const router = Router()

router.use(authenticate, authorize('ADMIN'))

router.get('/', getInventory)
router.get('/summary', getInventorySummary)
router.patch('/:id/adjust', adjustStock)

export default router
