import { z } from 'zod'
import { sendSchema, verifySchema } from './modules/auth/otp.js'
import { loginSchema } from './modules/auth/auth.controller.js'
import { schema as categorySchema, updateCategorySchema } from './modules/categories/category.controller.js'
import * as admin from './modules/admin/admin.validation.js'
import * as cart from './modules/cart/cart.validation.js'
import * as inventory from './modules/inventory/inventory.validation.js'
import * as order from './modules/orders/order.validation.js'
import * as product from './modules/products/product.validation.js'
import * as user from './modules/users/user.validation.js'

const paths = {}
const tags = []
const json = schema => ({ 'application/json': { schema } })

function input(validator) {
	const { $schema, ...schema } = z.toJSONSchema(validator, { io: 'input' })
	return schema
}

const imageUpload = {
	'multipart/form-data': {
		schema: {
			type: 'object',
			required: ['image'],
			properties: { image: { type: 'string', format: 'binary' } },
		},
	},
}

const publicAccess = 'Public'
const signedIn = 'Signed in'
const staff = 'Admin only'

function group(module, name) {
	tags.push({ name })
	return (method, suffix, summary, access, options = {}) => {
		const { body, query, description, example } = options
		// OpenAPI forbids duplicate templates differing only by parameter name.
		// Put the API prefix in the server URL for ID writes sharing a slug URL.
		const idWrite = ['categories', 'products'].includes(module) && suffix === '/{id}' && method !== 'get'
		const path = (idWrite ? '/' : '/api/') + module + suffix
		const parameters = Array.from(path.matchAll(/\{(\w+)\}/g), ([, name]) => ({
			name, in: 'path', required: true,
			schema: name === 'slug' ? input(options.slug) : { type: 'integer', minimum: 1 },
			example: name === 'slug' ? options.slugExample : undefined,
		}))
		if (query) {
			for (const [name, schema] of Object.entries(input(query).properties)) {
				parameters.push({ name, in: 'query', schema })
			}
		}

		const authenticated = access !== publicAccess
		const success = {
			description: summary,
			content: json({ $ref: module === 'auth' ? '#/components/schemas/AuthResult' : '#/components/schemas/Result' }),
		}
		const error = description => ({ description, content: json({ $ref: '#/components/schemas/Error' }) })
		const responses = {
			[method === 'post' && module !== 'auth' ? 201 : 200]: success,
			default: error('Request failed'),
		}
		if (body || parameters.length) responses[400] = error('Invalid request')
		if (authenticated || suffix === '/admin/login') responses[401] = error('Invalid credentials or unavailable session')
		if (access === staff) responses[403] = error('ADMIN role required')
		if (path.includes('{')) responses[404] = error('Resource not found')
		if (module === 'auth' && body) responses[429] = { description: 'Rate limit or resend cooldown reached' }
		if (suffix === '/send-otp') responses[503] = error('SMS delivery unavailable')
		if (['/send-otp', '/verify-otp'].includes(suffix)) responses[403] = error('Account unavailable')
		if (suffix === '/verify-otp') responses[409] = error('Phone unavailable')
		if (body === imageUpload) responses[413] = error('Image exceeds 5 MB')
		if (path === '/api/cart/items') responses[200] = { ...success, description: 'Existing item updated' }

		const operation = {
			tags: [name], summary: `[${access}] ${summary}`, description,
			security: authenticated ? [{ bearerAuth: [] }] : [],
			parameters, responses,
		}
		if (idWrite) operation.servers = [{ url: '/api' }]
		if (body) {
			const content = body === imageUpload ? imageUpload : json(input(body))
			if (example) content['application/json'].example = example
			operation.requestBody = { required: true, content }
		}
		paths[path] ??= {}
		paths[path][method] = operation
	}
}

const auth = group('auth', 'Authentication')
const credentials = { email: 'admin@example.com', password: 'Example123!' }
auth('post', '/admin/login', 'Sign in as an admin with email and password', publicAccess, { body: loginSchema, example: credentials })
auth('get', '/me', 'Check the current session', signedIn)
const phone = '+998901234567'
auth('post', '/send-otp', 'Send an SMS code via Eskiz', publicAccess, {
	body: sendSchema, example: { phone },
	description: 'Uzbek numbers only. Codes expire in 120 seconds. Resend after 60 seconds. A new code replaces any previous code.',
})
auth('post', '/verify-otp', 'Sign in or create a customer account', publicAccess, {
	body: verifySchema, example: { phone, code: '012345' },
	description: 'Five attempts per code. Returns a customer JWT immediately. New accounts have null names until profile completion. Legacy unverified accounts require review.',
})

const categories = group('categories', 'Categories')
categories('get', '', 'List active categories', publicAccess)
categories('get', '/{slug}', 'Get an active category by slug', publicAccess, {
	slug: categorySchema.shape.slug, slugExample: 'whole-grains',
})
categories('post', '', 'Create a category', staff, { body: categorySchema })
categories('patch', '/{id}', 'Update a category', staff, { body: updateCategorySchema })
categories('delete', '/{id}', 'Deactivate a category', staff)

const products = group('products', 'Products')
const variant = { name: { uz: '1 kg', en: '1 kg', ru: '1 кг' }, sku: 'RICE-1KG', price: 25000, stock: 10 }
const pricing = 'Use at most two decimal places. Discount price must be below price. Set discountPrice to null to remove a discount.'
products('get', '', 'Search and filter products', publicAccess, { query: product.productQuerySchema })
products('get', '/{slug}', 'Get product details by slug', publicAccess, {
	slug: product.productSchema.shape.slug, slugExample: 'brown-rice',
})
products('post', '', 'Create a product with variants', staff, {
	body: product.createProductSchema, description: pricing,
	example: { name: { uz: 'Guruch', en: 'Rice', ru: 'Рис' }, slug: 'rice', categoryId: 1, variants: [variant] },
})
products('patch', '/{id}', 'Update a product', staff, { body: product.updateProductSchema })
products('delete', '/{id}', 'Deactivate a product', staff)
products('post', '/{id}/variants', 'Add a variant', staff, { body: product.variantSchema, description: pricing, example: variant })
products('patch', '/{id}/variants/{variantId}', 'Update a variant', staff, {
	body: product.updateVariantSchema, description: 'Supply at least one field. ' + pricing, example: { stock: 20 },
})
products('post', '/{id}/images', 'Upload one product image', staff, { body: imageUpload, description: 'JPEG, PNG or WebP up to 5 MB.' })
products('patch', '/{id}/images/{imageId}', 'Update image details', staff, { body: product.updateImageSchema })
products('delete', '/{id}/images/{imageId}', 'Delete an image', staff)

const users = group('users', 'Profile and addresses')
users('get', '/me', 'Get my profile', signedIn)
users('patch', '/me', 'Update my profile', signedIn, { body: user.updateProfileSchema })
users('get', '/me/addresses', 'List my addresses', signedIn)
users('post', '/me/addresses', 'Save an address', signedIn, { body: user.addressSchema })
users('patch', '/me/addresses/{id}', 'Update an address', signedIn, { body: user.updateAddressSchema })
users('delete', '/me/addresses/{id}', 'Delete an address', signedIn)

const basket = group('cart', 'Cart')
basket('get', '', 'View my cart', signedIn)
basket('post', '/items', 'Add a variant to my cart', signedIn, { body: cart.addItemSchema })
basket('patch', '/items/{id}', 'Set cart item quantity', signedIn, { body: cart.updateItemSchema })
basket('delete', '/items/{id}', 'Remove a cart item', signedIn)
basket('delete', '', 'Clear my cart', signedIn)

const orders = group('orders', 'Orders')
orders('post', '/checkout', 'Create an order from my cart', signedIn, {
	body: order.checkoutSchema, example: { addressId: 1, customerPhone: '+998901234567', lang: 'uz' },
})
orders('get', '', 'List my orders', signedIn, { query: order.orderQuerySchema })
orders('get', '/{id}', 'Get my order', signedIn)
orders('patch', '/{id}/cancel', 'Cancel my order', signedIn)
orders('get', '/admin', 'Filter all orders', staff, { query: order.adminOrderQuerySchema })
orders('get', '/admin/{id}', 'Get an order', staff)
orders('patch', '/admin/{id}/status', 'Change order status', staff, { body: order.updateOrderStatusSchema })

const stock = group('inventory', 'Inventory')
stock('get', '', 'List variant stock levels', staff, { query: inventory.inventoryQuerySchema })
stock('get', '/summary', 'Get inventory totals', staff, { query: inventory.inventoryQuerySchema.pick({ threshold: true }) })
stock('patch', '/{id}/adjust', 'Increase or decrease variant stock', staff, { body: inventory.adjustStockSchema })

const management = group('admin', 'Administration')
management('get', '/dashboard', 'Get dashboard metrics', staff, { query: admin.dashboardQuerySchema })
management('get', '/categories', 'Search categories by activity status', staff, { query: admin.listQuerySchema })
management('get', '/products', 'Search products by activity status', staff, { query: admin.listQuerySchema })
management('get', '/products/{id}', 'Inspect product details', staff)
management('get', '/customers', 'Search customers', staff, { query: admin.listQuerySchema })
management('get', '/customers/{id}', 'Inspect customer details', staff)
management('get', '/customers/{id}/orders', 'List customer orders', staff, { query: admin.listQuerySchema.pick({ page: true, limit: true }) })
management('patch', '/customers/{id}/status', 'Activate or deactivate a customer', staff, { body: admin.updateCustomerStatusSchema })

const count = Object.values(paths).reduce((total, methods) => total + Object.keys(methods).length, 0)

export const spec = {
	openapi: '3.1.0',
	info: {
		title: 'Juvaz API', version: '1.0.0',
		description: `${count} operations across ${tags.length} modules. Sign in with POST /api/auth/admin/login or verify a customer code at POST /api/auth/verify-otp, then paste the token into **Authorize** without the Bearer prefix. Admin operations require the ADMIN role. Try it out sends real requests to this server. Replace sample IDs with existing IDs.`,
	},
	tags, paths,
	components: {
		securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
		schemas: {
			Result: {
				type: 'object',
				properties: { success: { type: 'boolean' }, data: {}, message: { type: 'string' } },
			},
			AuthResult: {
				type: 'object',
				properties: {
					success: { type: 'boolean' }, user: { type: 'object' },
					token: { type: 'string', description: 'Session JWT' },

					phone: { type: 'string' }, expiresIn: { type: 'integer' }, resendAfter: { type: 'integer' },
				},
			},
			Error: {
				type: 'object',
				properties: { message: { type: 'string' }, errors: { type: 'array', items: { type: 'object' } }, success: { type: 'boolean' } },
			},
		},
	},
}
