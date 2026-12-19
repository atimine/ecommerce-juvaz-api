import { Router } from 'express'
import { dashboardRoles } from '../../common/roles.js'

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
router.get('/admin', authorize(...dashboardRoles), getAdminOrders)
router.get('/admin/:id', authorize(...dashboardRoles), getAdminOrder)
router.patch('/admin/:id/status', authorize('ADMIN'), updateOrderStatus)

// CUSTOMER
router.use(authorize('CUSTOMER', 'ADMIN'))
router.post('/checkout', checkout)
router.get('/', getMyOrders)
router.get('/:id', getMyOrder)
router.patch('/:id/cancel', cancelOrder)

export default router
