import { z } from 'zod'
import { adminSetupSchema } from '../auth/auth.controller.js'
import { dashboardRoles } from '../../common/roles.js'

const role = z.enum(dashboardRoles)
export const createAdminSchema = adminSetupSchema.extend({ role: role.default('ADMIN') })
export const updateAdminSchema = adminSetupSchema.extend({ role }).partial().refine(
	data => Object.keys(data).length > 0, 'Provide at least one field',
)

export const dashboardQuerySchema = z.object({
	days: z.coerce.number().int().min(1).max(365).default(30),
	threshold: z.coerce.number().int().min(0).max(1000000).default(10),
})

export const idSchema = z
	.string()
	.regex(/^\d+$/)
	.pipe(z.coerce.number().int().positive().max(2147483647))

export const listQuerySchema = z.object({
	search: z.string().trim().min(1).max(150).optional(),
	isActive: z.enum(['true', 'false']).optional(),
	page: z.coerce.number().int().min(1).max(100000).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
})

export const adminListQuerySchema = listQuerySchema.extend({ role: role.optional() })

export const updateCustomerStatusSchema = z
	.object({
		isActive: z.boolean(),
	})
	.strict()
