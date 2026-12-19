import { Router } from 'express'

import {
	createAddress,
	deleteAddress,
	getAddresses,
	getProfile,
	updateAddress,
	updateProfile,
} from './user.controller.js'

import {
	authenticate,
	authorize,
} from '../../common/middlewares/auth.middleware.js'

const router = Router()

router.use(authenticate, authorize('CUSTOMER', 'ADMIN'))

// PROFILE
router.get('/me', getProfile)
router.patch('/me', updateProfile)

// ADDRESSES
router.get('/me/addresses', getAddresses)

router.post('/me/addresses', createAddress)
router.patch('/me/addresses/:id', updateAddress)
router.delete('/me/addresses/:id', deleteAddress)

export default router
