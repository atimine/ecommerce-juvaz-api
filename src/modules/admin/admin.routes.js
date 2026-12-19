import { Router } from 'express'
import {
	authenticate,
	authorize,
} from '../../common/middlewares/auth.middleware.js'
import { upload } from '../../common/middlewares/upload.middleware.js'
import {
	adminBanners,
	createBanner,
	deleteBanner,
	updateBanner,
	uploadBanner,
} from '../banners/banner.js'
import { adminReviews, removeReview } from '../products/reviews.js'
import {
	createAdmin,
	deleteAdmin,
	getAdmin,
	getAdminCategories,
	getAdminProduct,
	getAdminProducts,
	getAdmins,
	getCustomer,
	getCustomerOrders,
	getCustomers,
	getDashboard,
	updateAdmin,
	updateAdminStatus,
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
router.get('/admins', ownerOnly, getAdmins)
router.get('/admins/:id', ownerOnly, getAdmin)
router.delete('/admins/:id', ownerOnly, deleteAdmin)
router.patch('/admins/:id', ownerOnly, updateAdmin)
router.patch('/admins/:id/status', ownerOnly, updateAdminStatus)
router.post('/admins', ownerOnly, createAdmin)

router.get('/dashboard', getDashboard)
router.get('/categories', getAdminCategories)
router.get('/products', getAdminProducts)
router.get('/products/:id', getAdminProduct)
router.get('/customers', getCustomers)
router.get('/customers/:id', getCustomer)
router.get('/customers/:id/orders', getCustomerOrders)

router.patch('/customers/:id/status', updateCustomerStatus)

export default router
