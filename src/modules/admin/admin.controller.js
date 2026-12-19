import { gallery } from '../../common/media.js'
import { dashboardRoles } from '../../common/roles.js'
import { endpoint } from '../../common/endpoint.js'
import { z } from 'zod'
import bcrypt from 'bcrypt'
import { publicFields } from '../auth/auth.controller.js'
import prisma from '../../config/db.js'
import {
	listQuerySchema,
	adminListQuerySchema,
	dashboardQuerySchema,
	idSchema,
	updateCustomerStatusSchema,
	createAdminSchema,
	updateAdminSchema,
} from './admin.validation.js'

export const getDashboard = async (req, res, next) => {
	try {
		const { days, threshold } = dashboardQuerySchema.parse(req.query)

		const now = new Date()
		const from = new Date(now.getTime() - days * 86400000)
		// Uzbekistan calendar boundaries, stored as UTC in PostgreSQL.
		const offset = 5 * 3600000
		const local = new Date(now.getTime() + offset)
		local.setUTCHours(0, 0, 0, 0)
		const today = new Date(local.getTime() - offset)
		const week = new Date(today.getTime() - ((local.getUTCDay() + 6) % 7) * 86400000)
		const month = new Date(today.getTime() - (local.getUTCDate() - 1) * 86400000)
		const paidSince = start => prisma.order.aggregate({
			where: {
				createdAt: { gte: start, lte: now },
				status: { not: 'CANCELLED' },
				paymentStatus: 'PAID',
				currency: 'UZS',
			},
			_sum: { total: true },
		})

		const period = {
			createdAt: {
				gte: from,
				lte: now,
			},
		}

		const salesFilter = {
			...period,
			status: { not: 'CANCELLED' },
		}

		const activeVariantFilter = {
			isActive: true,
			product: {
				isActive: true,
				category: { isActive: true },
			},
		}

		const [
			totalCustomers,
			newCustomers,
			activeCustomers,
			newCustomersToday,
			dailyRevenue,
			weeklyRevenue,
			monthlyRevenue,
			topProducts,
			totalProducts,
			totalCategories,
			orderStats,
			sales,
			revenue,
			recentOrders,
			bestSellers,
			lowStock,
			outOfStock,
			lowStockProducts,
		] = await prisma.$transaction(
			[
				// CUSTOMERS
				prisma.user.count({
					where: { role: 'CUSTOMER' },
				}),

				prisma.user.count({
					where: {
						role: 'CUSTOMER',
						...period,
					},
				}),

				prisma.user.count({ where: { role: 'CUSTOMER', isActive: true } }),
				prisma.user.count({
					where: { role: 'CUSTOMER', createdAt: { gte: today, lte: now } },
				}),
				paidSince(today),
				paidSince(week),
				paidSince(month),

				// Combine variants of the same product using historical order prices.
				prisma.$queryRaw`
					SELECT p.id, p.name, SUM(i.quantity) AS quantity,
						SUM(i.total) AS "totalSales"
					FROM "OrderItem" i
					JOIN "Order" o ON o.id = i."orderId"
					JOIN "ProductVariant" v ON v.id = i."variantId"
					JOIN "Product" p ON p.id = v."productId"
					WHERE o.status <> 'CANCELLED' AND o.currency = 'UZS'
						AND o."createdAt" BETWEEN ${from} AND ${now}
					GROUP BY p.id
					ORDER BY SUM(i.quantity) DESC, p.id
					LIMIT 10
				`,

				// PRODUCTS
				prisma.product.count({
					where: {
						isActive: true,
						category: { isActive: true },
					},
				}),

				prisma.category.count({
					where: { isActive: true },
				}),

				// ORDER STATISTICS
				prisma.order.groupBy({
					by: ['status'],
					where: period,
					_count: { _all: true },
				}),

				// TOTAL ORDER VALUE
				prisma.order.aggregate({
					where: salesFilter,
					_sum: { total: true },
					_avg: { total: true },
				}),

				// RECORDED PAID REVENUE
				prisma.order.aggregate({
					where: {
						...salesFilter,
						paymentStatus: 'PAID',
					},
					_sum: { total: true },
				}),

				// RECENT ORDERS
				prisma.order.findMany({
					orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
					take: 10,
					select: {
						id: true,
						orderNumber: true,
						customerName: true,
						status: true,
						paymentStatus: true,
						total: true,
						currency: true,
						createdAt: true,
					},
				}),

				// BEST-SELLING PRODUCTS BY SKU
				prisma.orderItem.groupBy({
					by: ['sku'],
					where: {
						order: salesFilter,
					},
					_sum: {
						quantity: true,
						total: true,
					},
					orderBy: [{ _sum: { quantity: 'desc' } }, { sku: 'asc' }],
					take: 5,
				}),

				// LOW STOCK
				prisma.productVariant.count({
					where: {
						...activeVariantFilter,
						stock: { gt: 0, lte: threshold },
					},
				}),

				// OUT OF STOCK
				prisma.productVariant.count({
					where: {
						...activeVariantFilter,
						stock: 0,
					},
				}),

				// STOCK ALERTS
				prisma.productVariant.findMany({
					where: {
						...activeVariantFilter,
						stock: { lte: threshold },
					},
					select: {
						id: true,
						name: true,
						sku: true,
						stock: true,
						product: {
							select: {
								id: true,
								name: true,
							},
						},
					},
					orderBy: [{ stock: 'asc' }, { id: 'asc' }],
					take: 10,
				}),
			],
			{
				isolationLevel: 'RepeatableRead',
			},
		)

		const orders = {
			PENDING: 0,
			CONFIRMED: 0,
			PROCESSING: 0,
			SHIPPED: 0,
			DELIVERED: 0,
			CANCELLED: 0,
		}

		for (const item of orderStats) {
			orders[item.status] = item._count._all
		}

		const totalOrders = Object.values(orders).reduce(
			(sum, count) => sum + count,
			0,
		)

		return res.json({
			success: true,
			data: {
				period: {
					days,
					from,
					to: now,
				},

				overview: {
					totalCustomers,
					newCustomers,
					activeCustomers,
					newCustomersToday,
					totalProducts,
					totalCategories,
					totalOrders,
					totalSales: sales._sum.total?.toFixed(2) ?? '0.00',
					totalRevenue: revenue._sum.total?.toFixed(2) ?? '0.00',
					averageOrderValue: sales._avg.total?.toFixed(2) ?? '0.00',
					currency: 'UZS',
				},

				revenueToDate: {
					timezone: 'Asia/Tashkent',
					currency: 'UZS',
					today: dailyRevenue._sum.total?.toFixed(2) ?? '0.00',
					week: weeklyRevenue._sum.total?.toFixed(2) ?? '0.00',
					month: monthlyRevenue._sum.total?.toFixed(2) ?? '0.00',
				},
				topProducts: topProducts.map(product => ({
					...product,
					quantity: Number(product.quantity),
					totalSales: product.totalSales.toFixed(2),
				})),
				orders,

				inventory: {
					lowStock,
					outOfStock,
					threshold,
					alerts: lowStockProducts,
				},

				bestSellers: bestSellers.map(item => ({
					sku: item.sku,
					quantity: item._sum.quantity ?? 0,
					totalSales: item._sum.total?.toFixed(2) ?? '0.00',
				})),

				recentOrders,
			},
		})
	} catch (error) {
		if (error instanceof z.ZodError) {
			return res.status(400).json({
				success: false,
				message: 'Validation failed',
				errors: error.issues,
			})
		}

		next(error)
	}
}

const customerFields = {
	id: true,
	firstName: true,
	lastName: true,
	email: true,
	phone: true,
	isActive: true,
	createdAt: true,
	updatedAt: true,
	_count: {
		select: { orders: true },
	},
}

const handleAdminError = (error, res, next) => {
	if (error instanceof z.ZodError) {
		return res.status(400).json({
			success: false,
			message: 'Validation failed',
			errors: error.issues,
		})
	}

	if (error.code === 'P2025') {
		return res.status(404).json({
			success: false,
			message: 'Customer not found',
		})
	}

	next(error)
}

const catalogList = (model, include) => async (req, res, next) => {
	try {
		const { page, limit, search, isActive } = listQuerySchema.parse(req.query)
		const where = {}
		if (isActive !== undefined) where.isActive = isActive === 'true'
		if (search) {
			where.OR = ['uz', 'ru', 'en'].map(lang => ({
				name: { path: [lang], string_contains: search, mode: 'insensitive' },
			}))
			where.OR.push({ slug: { contains: search, mode: 'insensitive' } })
			if (model === 'product') {
				where.OR.push({
					variants: { some: { sku: { contains: search, mode: 'insensitive' } } },
				})
			}
		}

		const [data, total] = await prisma.$transaction([
			prisma[model].findMany({
				where,
				include,
				orderBy: { id: 'desc' },
				skip: (page - 1) * limit,
				take: limit,
			}),
			prisma[model].count({ where }),
		])
		res.json({
			success: true,
			data,
			pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
		})
	} catch (error) {
		handleAdminError(error, res, next)
	}
}

export const getAdminCategories = catalogList('category', {
	_count: { select: { products: true, children: true } },
})

const productDetails = {
	category: true,
	variants: { orderBy: { id: 'asc' }, include: { images: gallery } },
	images: { orderBy: [{ position: 'asc' }, { id: 'asc' }] },
}

export const getAdminProducts = catalogList('product', productDetails)

export const getAdminProduct = async (req, res, next) => {
	try {
		const id = idSchema.parse(req.params.id)
		const data = await prisma.product.findUnique({
			where: { id },
			include: productDetails,
		})
		if (!data) {
			return res.status(404).json({ success: false, message: 'Product not found' })
		}
		res.json({ success: true, data })
	} catch (error) {
		handleAdminError(error, res, next)
	}
}

const adminFields = { ...publicFields, isActive: true, createdAt: true, updatedAt: true }
const dashboardFilter = { in: dashboardRoles }

const listUsers = (schema, defaultRole, select) => async (req, res, next) => {
	try {
		const { search, isActive, page, limit, role = defaultRole } = schema.parse(req.query)
		const where = { role }

		if (isActive !== undefined) {
			where.isActive = isActive === 'true'
		}

		if (search) {
			const containsText = value => ({
				contains: value.replace(/[\\%_]/g, '\\$&'),
				mode: 'insensitive',
			})

			where.OR = ['firstName', 'lastName', 'email', 'phone'].map(field => ({
				[field]: containsText(search),
			}))

			const words = search.split(/\s+/)
			if (words.length > 1) {
				where.OR.push({
					AND: words.map(word => ({
						OR: [
							{ firstName: containsText(word) },
							{ lastName: containsText(word) },
						],
					})),
				})
			}
		}

		const [users, total] = await prisma.$transaction([
			prisma.user.findMany({
				where,
				select,
				orderBy: { id: 'desc' },
				skip: (page - 1) * limit,
				take: limit,
			}),
			prisma.user.count({ where }),
		])

		res.json({
			success: true,
			data: users,
			pagination: {
				page,
				limit,
				total,
				totalPages: Math.ceil(total / limit),
			},
		})
	} catch (error) {
		handleAdminError(error, res, next)
	}
}

export const getCustomers = listUsers(listQuerySchema, 'CUSTOMER', customerFields)
export const getAdmins = listUsers(adminListQuerySchema, dashboardFilter, adminFields)

export const getAdmin = endpoint(async req => ({
	data: await prisma.user.findUniqueOrThrow({
		where: { id: idSchema.parse(req.params.id), role: dashboardFilter },
		select: adminFields,
	}),
}))

const writeAdmin = (action, schema) => async (req, res, next) => {
	try {
		const create = action === 'create'
		const id = create ? undefined : idSchema.parse(req.params.id)
		const { password, ...data } = schema ? schema.parse(req.body) : {}
		const actor = req.user.id
		if (id === actor && (action === 'delete' || data.isActive === false ||
			(data.role && data.role !== 'SUPER_ADMIN'))) {
			return res.status(403).json({ success: false, message: 'You cannot remove your own super admin access' })
		}
		if (password) data.passwordHash = await bcrypt.hash(password, 12)
		const admin = await prisma.$transaction(async tx => {
			// Lock both accounts in ID order so simultaneous changes cannot remove both owners.
			const accounts = await tx.$queryRaw`
				SELECT id, role, email, "isActive" FROM "User"
				WHERE id IN (${actor}, ${id ?? actor}) ORDER BY id FOR UPDATE
			`
			if (!accounts.some(row => row.id === actor && row.isActive && row.role === 'SUPER_ADMIN')) return null
			if (create) return tx.user.create({ data, select: adminFields })
			const where = { id, role: dashboardFilter }
			if (action === 'delete') return tx.user.delete({ where, select: { id: true } })
			const current = accounts.find(row => row.id === id)
			if (password || data.isActive === false || (data.role && data.role !== current?.role) ||
				(data.email && data.email !== current?.email)) {
				data.refreshTokens = { updateMany: { where: { revokedAt: null }, data: { revokedAt: new Date() } } }
			}
			return tx.user.update({ where, data, select: adminFields })
		})
		if (!admin) return res.status(403).json({ success: false, message: 'Super admin access required' })
		res.status(create ? 201 : 200).json({ success: true, data: admin })
	} catch (error) {
		if (error.code === 'P2002') {
			return res.status(409).json({ success: false, message: 'Email already in use' })
		}
		if (error.code === 'P2025') {
			return res.status(404).json({ success: false, message: 'Dashboard account not found' })
		}
		handleAdminError(error, res, next)
	}
}

export const createAdmin = writeAdmin('create', createAdminSchema)
export const updateAdmin = writeAdmin('update', updateAdminSchema)
export const updateAdminStatus = writeAdmin('update', updateCustomerStatusSchema)
export const deleteAdmin = writeAdmin('delete')

// GET SINGLE CUSTOMER
export const getCustomer = async (req, res, next) => {
	try {
		const id = idSchema.parse(req.params.id)

		const customer = await prisma.user.findFirst({
			where: {
				id,
				role: 'CUSTOMER',
			},
			select: {
				...customerFields,
				addresses: true,
			},
		})

		if (!customer) {
			return res.status(404).json({
				success: false,
				message: 'Customer not found',
			})
		}

		const spending = await prisma.order.aggregate({
			where: {
				userId: id,
				status: { not: 'CANCELLED' },
				paymentStatus: 'PAID',
			},
			_sum: { total: true },
		})

		res.json({
			success: true,
			data: {
				...customer,
				totalSpent: spending._sum.total?.toFixed(2) ?? '0.00',
				currency: 'UZS',
			},
		})
	} catch (error) {
		handleAdminError(error, res, next)
	}
}

// GET CUSTOMER ORDERS
export const getCustomerOrders = async (req, res, next) => {
	try {
		const id = idSchema.parse(req.params.id)
		const { page, limit } = listQuerySchema.parse(req.query)

		const customer = await prisma.user.findFirst({
			where: { id, role: 'CUSTOMER' },
			select: { id: true },
		})

		if (!customer) {
			return res.status(404).json({
				success: false,
				message: 'Customer not found',
			})
		}

		const where = {
			userId: id,
			user: { role: 'CUSTOMER' },
		}

		const [orders, total] = await prisma.$transaction([
			prisma.order.findMany({
				where,
				include: { items: true },
				orderBy: { id: 'desc' },
				skip: (page - 1) * limit,
				take: limit,
			}),
			prisma.order.count({ where }),
		])

		res.json({
			success: true,
			data: orders,
			pagination: {
				page,
				limit,
				total,
				totalPages: Math.ceil(total / limit),
			},
		})
	} catch (error) {
		handleAdminError(error, res, next)
	}
}

// ACTIVATE / DEACTIVATE CUSTOMER
export const updateCustomerStatus = async (req, res, next) => {
	try {
		const id = idSchema.parse(req.params.id)

		const { isActive } = updateCustomerStatusSchema.parse(req.body)

		const customer = await prisma.user.update({
			where: {
				id,
				role: 'CUSTOMER',
			},
			data: {
				isActive,
				...(!isActive && { refreshTokens: { updateMany: { where: { revokedAt: null }, data: { revokedAt: new Date() } } } }),
			},
			select: customerFields,
		})

		res.json({
			success: true,
			message: isActive ? 'Customer activated' : 'Customer deactivated',
			data: customer,
		})
	} catch (error) {
		handleAdminError(error, res, next)
	}
}
