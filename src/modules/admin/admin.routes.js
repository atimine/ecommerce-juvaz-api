import { Router } from 'express'
import { upload } from '../../common/middlewares/upload.middleware.js'
import { adminReviews, removeReview } from '../products/reviews.js'
import { adminBanners, createBanner, updateBanner, uploadBanner, deleteBanner } from '../banners/banner.js'
import {
	authenticate,
	authorize,
} from '../../common/middlewares/auth.middleware.js'
import {
	getAdminCategories,
	createAdmin,
	getAdmins,
	updateAdmin,
	updateAdminStatus,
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

router.get('/reviews', adminReviews)
router.delete('/reviews/:id', removeReview)
router.get('/banners', adminBanners)
router.post('/banners', createBanner)
router.patch('/banners/:id', updateBanner)
router.put('/banners/:id/image', upload.single('image'), uploadBanner)
router.delete('/banners/:id', deleteBanner)

const ownerOnly = authorize('SUPER_ADMIN')
router.post('/admins', ownerOnly, createAdmin)
router.get('/admins', ownerOnly, getAdmins)
router.patch('/admins/:id', ownerOnly, updateAdmin)
router.patch('/admins/:id/status', ownerOnly, updateAdminStatus)

router.get('/dashboard', getDashboard)
router.get('/categories', getAdminCategories)
router.get('/products', getAdminProducts)
router.get('/products/:id', getAdminProduct)
router.get('/customers', getCustomers)
router.get('/customers/:id', getCustomer)
router.get('/customers/:id/orders', getCustomerOrders)

router.patch('/customers/:id/status', updateCustomerStatus)

export default router
