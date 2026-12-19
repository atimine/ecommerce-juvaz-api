import { createHash, randomBytes, randomUUID } from 'node:crypto'
import jwt from 'jsonwebtoken'
import prisma from '../../config/db.js'

const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000
const hashToken = raw => createHash('sha256').update(raw).digest('hex')
const newToken = () => randomBytes(48).toString('hex')

function bundle(session, refreshToken) {
	const token = jwt.sign({ userId: session.userId, sid: session.id }, process.env.JWT_SECRET, {
		algorithm: 'HS256',
		expiresIn: process.env.JWT_EXPIRES_IN || '15m',
		jwtid: randomUUID(),
	})
	return { token, refreshToken, refreshExpiresAt: session.expiresAt }
}

export async function issueSession(userId, db = prisma) {
	const refreshToken = newToken()
	await db.refreshToken.deleteMany({
		where: { userId, OR: [{ revokedAt: { not: null } }, { expiresAt: { lte: new Date() } }] },
	})
	const session = await db.refreshToken.create({
		data: { userId, tokenHash: hashToken(refreshToken), expiresAt: new Date(Date.now() + REFRESH_TTL_MS) },
	})
	return bundle(session, refreshToken)
}

export function rotateSession(raw) {
	return prisma.$transaction(async tx => {
		const refreshToken = newToken()
		// A single conditional write consumes the old secret exactly once.
		// Keep the original session ID and absolute expiry across renewals.
		const [session] = await tx.refreshToken.updateManyAndReturn({
			where: {
				tokenHash: hashToken(raw), revokedAt: null, expiresAt: { gt: new Date() },
				user: { isActive: true },
			},
			data: { tokenHash: hashToken(refreshToken) },
			select: { id: true, userId: true, expiresAt: true },
		})
		return session ? bundle(session, refreshToken) : null
	})
}

export function revokeRefreshToken(raw) {
	return prisma.refreshToken.updateMany({
		where: { tokenHash: hashToken(raw), revokedAt: null },
		data: { revokedAt: new Date() },
	})
}
