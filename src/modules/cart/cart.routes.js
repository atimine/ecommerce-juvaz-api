import { Router } from 'express'

import {
	addItem,
	clearCart,
	getCart,
	removeItem,
	updateItem,
} from './cart.controller.js'

import { authenticate } from '../../common/middlewares/auth.middleware.js'

const router = Router()

router.use(authenticate)

router.get('/', getCart)
router.post('/items', addItem)
router.patch('/items/:id', updateItem)
router.delete('/items/:id', removeItem)
router.delete('/', clearCart)

export default router
