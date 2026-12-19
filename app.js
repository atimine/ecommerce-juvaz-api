import cors from 'cors'
import dotenv from 'dotenv'
import express from 'express'
import helmet from 'helmet'
import morgan from 'morgan'
import swaggerUi from 'swagger-ui-express'
import { errorHandler } from './src/common/middlewares/error.middleware.js'
import adminRoutes from './src/modules/admin/admin.routes.js'
import { bootstrapAdmin } from './src/modules/admin/bootstrap.js'
import authRoutes from './src/modules/auth/auth.routes.js'
import bannerRoutes from './src/modules/banners/banner.routes.js'
import cartRoutes from './src/modules/cart/cart.routes.js'
import wishlistRoutes from './src/modules/wishlist/wishlist.routes.js'
import categoryRoutes from './src/modules/categories/category.routes.js'
import inventoryRoutes from './src/modules/inventory/inventory.routes.js'
import orderRoutes from './src/modules/orders/order.routes.js'
import productRoutes from './src/modules/products/product.routes.js'
import userRoutes from './src/modules/users/user.routes.js'
import { spec } from './src/openapi.js'

dotenv.config()

const PORT = process.env.PORT || 5000
const app = express()

app.use(helmet())
app.use(cors())
app.use(express.json())
app.use(morgan('dev'))

app.get('/api-docs.json', (req, res) => res.json(spec))
app.use(
	'/api-docs',
	swaggerUi.serve,
	swaggerUi.setup(null, {
		customSiteTitle: 'Juvaz API',
		swaggerOptions: {
			url: '/api-docs.json',
			filter: true,
			docExpansion: 'list',
			validatorUrl: null,
		},
	}),
)

app.use('/api/auth', authRoutes)
app.use('/api/banners', bannerRoutes)
app.use('/api/categories', categoryRoutes)
app.use('/api/products', productRoutes)
app.use('/api/cart', cartRoutes)
app.use('/api/wishlist', wishlistRoutes)
app.use('/api/users', userRoutes)
app.use('/api/orders', orderRoutes)
app.use('/api/inventory', inventoryRoutes)
app.use('/api/admin', adminRoutes)

app.use(
	'/uploads',
	express.static('uploads', {
		setHeaders: res => {
			res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
		},
	}),
)
app.use(errorHandler)

await bootstrapAdmin()
app.listen(PORT, () => {
	console.log(`Server running on port ${PORT}`)
})
