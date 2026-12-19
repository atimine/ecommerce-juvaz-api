import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import prisma from '../../config/db.js'
import { publicFields } from './auth.controller.js'
import { issueSession } from './refresh.js'
import smsService, { SmsError } from './eskiz.js'

export const sendSchema = z.strictObject({ phone: z.string().regex(/^\+998\d{9}$/) })
export const verifySchema = sendSchema.extend({ code: z.string().regex(/^\d{6}$/) })

function digest(phone, secret) {
	return createHmac('sha256', process.env.JWT_SECRET)
		.update('juvaz:otp:' + phone + ':' + secret).digest('hex')
}

const failure = (status, message) => ({ status, body: { success: false, message } })
const invalid = failure(400, 'Invalid or expired code')
const conflict = failure(409, 'Phone unavailable')

function handler(schema, run) {
	return async (req, res) => {
		const parsed = schema.safeParse(req.body)
		if (!parsed.success) return res.status(400).json({ success: false, errors: parsed.error.issues })
		if (!process.env.JWT_SECRET) return res.status(503).json({ message: 'Authentication unavailable' })
		try {
			const { status, body } = await run(parsed.data)
			res.status(status).json(body)
		} catch (error) {
			if (error.code === 'P2002') return res.status(409).json(conflict.body)
			throw error
		}
	}
}

export const sendOtp = handler(sendSchema, async ({ phone }) => {
	const account = await prisma.user.findUnique({ where: { phone }, select: { role: true, isActive: true } })
	if (account && (account.role !== 'CUSTOMER' || !account.isActive)) return failure(403, 'Account unavailable')
	const code = randomInt(1000000).toString().padStart(6, '0')
	const hash = digest(phone, code)
	const now = new Date()
	// Reserve the phone atomically before contacting Eskiz, even across server processes.
	const reserved = await prisma.$executeRaw`
		INSERT INTO "PhoneOtp" ("phone", "digest", "sentAt", "expiresAt")
		VALUES (${phone}, ${hash}, ${now}, ${new Date(+now + 120000)})
		ON CONFLICT ("phone") DO UPDATE SET "digest" = EXCLUDED."digest",
			"sentAt" = EXCLUDED."sentAt", "expiresAt" = EXCLUDED."expiresAt",
			"attempts" = 0, "verified" = false
		WHERE "PhoneOtp"."sentAt" <= ${new Date(+now - 60000)}`
	if (!reserved) return failure(429, 'Wait 60 seconds between codes')
	try {
		const template = process.env.ESKIZ_TEST_MODE === 'true'
			? 'Local OTP: {code}'
			: process.env.ESKIZ_TEMPLATE || 'Juvaz tasdiqlash kodi: {code}'
		if (!template.includes('{code}')) throw new SmsError('Missing {code} in ESKIZ_TEMPLATE')
		await smsService.send(phone, template.replace('{code}', code))
	} catch (error) {
		console.error('SMS delivery failed', error instanceof SmsError ? error.message : error.name)
		await prisma.phoneOtp.deleteMany({ where: { phone, digest: hash, sentAt: now } })
		return failure(503, 'SMS delivery unavailable')
	}
	return { status: 200, body: { success: true, expiresIn: 120, resendAfter: 60 } }
})

const fields = { ...publicFields, phone: true, phoneVerifiedAt: true, isActive: true }

export const verifyOtp = handler(verifySchema, ({ phone, code }) =>
	prisma.$transaction(async tx => {
		// Serialize attempts and account creation so only one request can use a code.
		const [otp] = await tx.$queryRaw`SELECT * FROM "PhoneOtp" WHERE phone = ${phone} FOR UPDATE`
		if (!otp || otp.verified || otp.expiresAt <= new Date() || otp.attempts >= 5) return invalid
		if (!timingSafeEqual(Buffer.from(digest(phone, code)), Buffer.from(otp.digest))) {
			await tx.phoneOtp.update({ where: { phone }, data: { attempts: { increment: 1 } } })
			return invalid
		}
		await tx.phoneOtp.update({ where: { phone }, data: { verified: true, expiresAt: new Date() } })
		await tx.$queryRaw`SELECT id FROM "User" WHERE phone = ${phone} FOR UPDATE`
		let user = await tx.user.findUnique({ where: { phone }, select: fields })
		if (!user) {
			user = await tx.user.create({
				data: { phone, phoneVerifiedAt: new Date(), role: 'CUSTOMER' },
				select: fields,
			})
		} else if (user.role !== 'CUSTOMER' || !user.isActive) {
			return failure(403, 'Account unavailable')
		} else if (!user.phoneVerifiedAt) {
			return failure(403, 'Phone ownership requires account review')
		}
		return { status: 200, body: { success: true, user, ...await issueSession(user.id, tx) } }
	})
)
