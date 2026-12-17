import { Router } from 'express'

import { checkout, getMyOrder, getMyOrders } from './order.controller.js'

import { authenticate } from '../../common/middlewares/auth.middleware.js'

const router = Router()

router.use(authenticate)

router.post('/checkout', checkout)
router.get('/', getMyOrders)
router.get('/:id', getMyOrder)

export default router
