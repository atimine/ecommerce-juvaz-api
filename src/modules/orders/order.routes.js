import { Router } from 'express'

import {
	cancelOrder,
	checkout,
	getAdminOrder,
	getAdminOrders,
	getMyOrder,
	getMyOrders,
	updateOrderStatus,
} from './order.controller.js'

import {
	authenticate,
	authorize,
} from '../../common/middlewares/auth.middleware.js'

const router = Router()

router.use(authenticate)

// ADMIN
router.get('/admin', authorize('ADMIN'), getAdminOrders)
router.get('/admin/:id', authorize('ADMIN'), getAdminOrder)
router.patch('/admin/:id/status', authorize('ADMIN'), updateOrderStatus)

// CUSTOMER
router.post('/checkout', checkout)
router.get('/', getMyOrders)
router.get('/:id', getMyOrder)
router.patch('/:id/cancel', cancelOrder)

export default router
