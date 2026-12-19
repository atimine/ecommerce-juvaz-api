import bcrypt from 'bcrypt'
import { staffRoles } from '../../common/roles.js'
import prisma from '../../config/db.js'
import { adminSetupSchema } from '../auth/auth.controller.js'
import { sendSchema } from '../auth/otp.js'

const adminSchema = adminSetupSchema.extend({
	phone: sendSchema.shape.phone.optional(),
})
const findAdmin = db =>
	db.user.findFirst({ where: { role: { in: staffRoles } }, select: { id: true } })

export async function bootstrapAdmin(env = process.env) {
	if (!env.ADMIN_PASSWORD) return
	if (await findAdmin(prisma)) {
		console.info('Admin setup skipped because an admin already exists. Existing credentials are unchanged.')
		return
	}

	const result = adminSchema.safeParse({
		firstName: env.ADMIN_FIRST_NAME || 'Juvaz',
		lastName: env.ADMIN_LAST_NAME || 'Admin',
		email: env.ADMIN_EMAIL,
		phone: env.ADMIN_PHONE || undefined,
		password: env.ADMIN_PASSWORD,
	})

	if (!result.success) {
		const fields = result.error.issues.map(issue =>
			issue.path[0] === 'phone' ? 'ADMIN_PHONE (leave blank or use +998 followed by 9 digits)' : issue.path.join('.'),
		)
		throw new Error(
			'Invalid admin bootstrap configuration for ' + fields.join(', '),
		)
	}

	const { password, ...profile } = result.data
	const passwordHash = await bcrypt.hash(password, 12)
	const created = await prisma.$transaction(async tx => {
		// Serialize first startup across instances and recheck after acquiring the lock.
		await tx.$executeRaw`LOCK TABLE "User" IN SHARE ROW EXCLUSIVE MODE`
		if (await findAdmin(tx)) return
		const existing = await tx.user.findFirst({
			where: {
				OR: [
					{ email: profile.email },
					...(profile.phone ? [{ phone: profile.phone }] : []),
				],
			},
			select: { id: true },
		})
		if (existing)
			throw new Error(
				'Admin bootstrap email or phone already belongs to another account',
			)
		await tx.user.create({ data: { ...profile, passwordHash, role: 'SUPER_ADMIN' } })
		return true
	})
	if (created) console.info('First admin created. Clear ADMIN_PASSWORD in .env.')
}
