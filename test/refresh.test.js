import 'dotenv/config'
import express from 'express'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import { testDatabase } from './database-helper.js'

// Simple end-to-end check of the refresh-token flow:
//   login -> get access+refresh tokens -> refresh -> logout -> refresh fails.
test(
	'Refresh token flow',
	{ skip: !process.env.OTP_TEST_DATABASE_URL },
	async t => {
		const prisma = await testDatabase(t)
		process.env.JWT_SECRET = randomBytes(32).toString('hex')

		const { default: authRoutes } =
			await import('../src/modules/auth/auth.routes.js')
		const { issueSession } =
			await import('../src/modules/auth/refresh.js')

		const app = express()
		app.use(express.json())
		app.use('/auth', authRoutes)
		const server = app.listen(0, '127.0.0.1')
		t.after(() => server.close())
		await once(server, 'listening')
		const base = 'http://127.0.0.1:' + server.address().port

		const post = async (path, body) => {
			const response = await fetch(base + path, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body),
			})
			return { status: response.status, ...(await response.json()) }
		}

		// A customer plus a session bundle (what login returns after this change).
		const user = await prisma.user.create({ data: { role: 'CUSTOMER' } })
		const { token, refreshToken } = await issueSession(user.id)
		assert.ok(token, 'login should return an access token')
		assert.ok(refreshToken, 'login should return a refresh token')
		assert.equal(token.split('.').length, 3, 'access token is a JWT')
		assert.notEqual(
			refreshToken.split('.').length,
			3,
			'refresh token is a plain random string',
		)

		// 1) Refresh with a valid token -> a new access token works on /me.
		const attempts = await Promise.all([post('/auth/refresh', { refreshToken }), post('/auth/refresh', { refreshToken })])
		assert.deepEqual(attempts.map(r => r.status).sort(), [200, 401])
		const refreshed = attempts.find(r => r.success)
		assert.notEqual(refreshed.refreshToken, refreshToken)
		assert.notEqual(refreshed.token, token)
		const stored = await prisma.refreshToken.findFirstOrThrow({ where: { userId: user.id } })
		assert.notEqual(stored.tokenHash, refreshed.refreshToken)
		assert.equal(refreshed.refreshExpiresAt, stored.expiresAt.toISOString())
		assert.equal(refreshed.status, 200)
		assert.ok(refreshed.token)
		const me = await fetch(base + '/auth/me', {
			headers: { Authorization: 'Bearer ' + refreshed.token },
		})
		assert.equal(me.status, 200)
		assert.equal((await me.json()).user.id, user.id)

		// 2) An unknown / garbage refresh token is rejected.
		assert.equal(
			(await post('/auth/refresh', { refreshToken: 'not-a-real-token' }))
				.status,
			401,
		)
		assert.equal((await post('/auth/refresh', {})).status, 400)

		// 3) Logout revokes the refresh token, so it can no longer be exchanged.
		assert.equal((await post('/auth/refresh', { refreshToken })).status, 401)
		const other = await issueSession(user.id)
		const latest = { refreshToken: refreshed.refreshToken }
		assert.equal((await post('/auth/logout', latest)).status, 200)
		assert.equal((await post('/auth/logout', latest)).status, 200)
		assert.equal((await post('/auth/refresh', latest)).status, 401)
		const check = async value => (await fetch(base + '/auth/me', {
			headers: { Authorization: 'Bearer ' + value },
		})).status
		assert.equal(await check(token), 401)
		assert.equal(await check(refreshed.token), 401)
		assert.equal(await check(other.token), 200)

		// 4) An expired refresh token is rejected even if it was never revoked.
		const expired = await issueSession(user.id)
		await prisma.refreshToken.updateMany({
			where: { userId: user.id, revokedAt: null },
			data: { expiresAt: new Date(Date.now() - 1000) },
		})
		assert.equal(
			(await post('/auth/refresh', { refreshToken: expired.refreshToken }))
				.status,
			401,
		)

		// 5) A deactivated user cannot refresh even with a valid token.
		const inactive = await prisma.user.create({
			data: { role: 'CUSTOMER', isActive: false },
		})
		const session = await issueSession(inactive.id)
		assert.equal(
			(await post('/auth/refresh', { refreshToken: session.refreshToken }))
				.status,
			401,
		)

		assert.equal(await check(expired.token), 401)
		assert.equal(await check(session.token), 401)
	},
)
