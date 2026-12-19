import { Router } from 'express'
import { publicBanners } from './banner.js'

const router = Router()
router.get('/', publicBanners)
export default router
