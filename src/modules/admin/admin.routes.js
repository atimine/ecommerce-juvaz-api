import { Router } from 'express'
import {
	authenticate,
	authorize,
} from '../../common/middlewares/auth.middleware.js'
import {
	getAdminCategories,
	getAdminProduct,
	getAdminProducts,
	getCustomer,
	getCustomerOrders,
	getCustomers,
	getDashboard,
	updateCustomerStatus,
} from './admin.controller.js'

const router = Router()

router.use(authenticate, authorize('ADMIN'))

router.get('/dashboard', getDashboard)
router.get('/categories', getAdminCategories)
router.get('/products', getAdminProducts)
router.get('/products/:id', getAdminProduct)
router.get('/customers', getCustomers)
router.get('/customers/:id', getCustomer)
router.get('/customers/:id/orders', getCustomerOrders)

router.patch('/customers/:id/status', updateCustomerStatus)

export default router
