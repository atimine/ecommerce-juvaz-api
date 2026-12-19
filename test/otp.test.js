import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import express from 'express'
import pg from 'pg'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import 'dotenv/config'

test('Customer OTP, admin passwords and replay protection', { skip: !process.env.OTP_TEST_DATABASE_URL }, async t => {
	const connectionString = process.env.OTP_TEST_DATABASE_URL
	const schema = 'otp_test_' + randomBytes(10).toString('hex')
	const db = new pg.Client({ connectionString })
	await db.connect()
	await db.query('CREATE SCHEMA ' + schema)
	const adapter = new PrismaPg({ connectionString, options: '-c search_path=' + schema }, { schema })
	const prisma = new PrismaClient({ adapter })
	t.after(async () => {
		await prisma.$disconnect()
		await db.query('DROP SCHEMA ' + schema + ' CASCADE')
		await db.end()
	})
	await db.query('SET search_path TO ' + schema)
	for (const folder of (await readdir('prisma/migrations')).sort()) {
		if (/^\d+_/.test(folder)) await db.query(await readFile('prisma/migrations/' + folder + '/migration.sql', 'utf8'))
	}
	assert.equal((await prisma.$queryRaw`SELECT current_schema() AS name`)[0].name, schema)
	globalThis.otpTestClient = prisma
	const hooks = registerHooks({
		load(url, context, next) {
			if (url.endsWith('/src/config/db.js')) {
				return { format: 'module', shortCircuit: true, source: 'export default globalThis.otpTestClient' }
			}
			return next(url, context)
		},
	})
	const { default: routes } = await import('../src/modules/auth/auth.routes.js')
	const { bootstrapAdmin } = await import('../src/modules/admin/bootstrap.js')
	hooks.deregister()
	delete globalThis.otpTestClient
	Object.assign(process.env, {
		NODE_ENV: 'test', SMS_MOCK: 'false', ESKIZ_TEST_MODE: 'false', ESKIZ_AUTH_URL: '', ESKIZ_SEND_URL: '',
		ESKIZ_EMAIL: 'test', ESKIZ_PASSWORD: 'fake', ESKIZ_FROM: 'test',
		ESKIZ_TEMPLATE: 'Code {code}', JWT_SECRET: randomBytes(32).toString('hex'),
	})
	const app = express()
	app.use(express.json(), routes)
	const server = app.listen(0, '127.0.0.1')
	t.after(() => server.close())
	await once(server, 'listening')
	const request = globalThis.fetch
	const messages = []
	let rejectSms = false
	t.mock.method(globalThis, 'fetch', async (url, { body, headers }) => {
		assert.equal(headers['Content-Type'], 'application/json')
		const data = JSON.parse(body)
		if (url.endsWith('/auth/login')) {
			assert.deepEqual(data, { email: 'test', password: 'fake' })
			return Response.json({ data: { token: 'fake' } })
		}
		assert.equal(headers.Authorization, 'Bearer fake')
		assert.equal(url, 'https://notify.eskiz.uz/api/message/sms/send')
		if (rejectSms) return Response.json({}, { status: 500 })
		assert.equal(data.from, 'test')
		messages.push({ phone: '+' + data.mobile_phone, code: data.message.slice(-6) })
		return Response.json({ status: 'waiting' })
	})
	async function post(path, data, token) {
		const response = await request('http://127.0.0.1:' + server.address().port + '/' + path, {
			method: 'POST', body: JSON.stringify(data),
			headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
		})
		return { status: response.status, ...await response.json() }
	}
	const phone = '+998901111111'
	for (const path of ['register', 'login', 'complete-registration', 'link-phone']) {
		const response = await request('http://127.0.0.1:' + server.address().port + '/' + path, { method: 'POST' })
		assert.equal(response.status, 404)
	}
	const send = () => post('send-otp', { phone })
	const verify = () => post('verify-otp', messages.at(-1))
	const sent = await Promise.all([send(), send()])
	assert.deepEqual(sent.map(r => r.status).sort(), [200, 429])
	assert.equal(messages.length, 1)
	assert.equal(messages[0].phone, phone)
	assert.match(messages[0].code, /^\d{6}$/)
	const attempts = await Promise.all([verify(), verify()])
	assert.deepEqual(attempts.map(r => r.status).sort(), [200, 400])
	const customer = attempts.find(r => r.success)
	assert.equal(customer.user.role, 'CUSTOMER')
	assert.equal(customer.user.firstName, null)
	assert.equal(customer.user.lastName, null)
	assert.ok(customer.user.phoneVerifiedAt)
	assert.ok(customer.token)
	const reset = () => prisma.phoneOtp.updateMany({ data: { sentAt: new Date(0) } })
	await reset()
	await send()
	assert.equal((await verify()).user.id, customer.user.id)

	const credentials = { email: 'admin@example.com', password: 'Example123' }
	const account = await prisma.user.update({ where: { id: customer.user.id }, data: { email: 'customer@example.com' } })
	const adminPhone = '+998902222222'
	const config = { ADMIN_EMAIL: credentials.email, ADMIN_PASSWORD: credentials.password, ADMIN_PHONE: adminPhone }
	await bootstrapAdmin({})
	await assert.rejects(bootstrapAdmin({ ...config, ADMIN_EMAIL: 'customer@example.com' }), /already belongs/)
	assert.equal(await prisma.user.count({ where: { role: 'ADMIN' } }), 0)
	await Promise.all([bootstrapAdmin(config), bootstrapAdmin(config)])
	assert.equal(await prisma.user.count({ where: { role: 'ADMIN' } }), 1)
	const admin = await prisma.user.findFirst({ where: { role: 'ADMIN' } })
	assert.equal(admin.phoneVerifiedAt, null)
	await bootstrapAdmin({ ...config, ADMIN_PASSWORD: 'ChangedPassword' })
	assert.equal((await prisma.user.findUnique({ where: { id: account.id } })).role, 'CUSTOMER')
	await prisma.user.update({ where: { id: account.id }, data: { passwordHash: admin.passwordHash } })
	assert.equal((await post('admin/login', { ...credentials, email: account.email })).status, 401)
	const login = await post('admin/login', credentials)
	assert.ok(login.token)
	assert.equal(login.user.role, 'ADMIN')
	const sendAdmin = () => post('send-otp', { phone: adminPhone })
	const count = messages.length
	assert.equal((await sendAdmin()).status, 403)
	assert.equal(messages.length, count)
	// An in-flight code must not work after the customer is promoted.
	await reset()
	await send()
	await prisma.user.update({ where: { id: account.id }, data: { role: 'ADMIN' } })
	assert.equal((await verify()).status, 403)
	await prisma.user.update({ where: { id: account.id }, data: { role: 'CUSTOMER' } })
	await reset()
	// Exercise additional sends through a fresh IP limiter in a second test window.
	t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
	t.mock.timers.tick(16 * 60 * 1000)
	await prisma.user.update({ where: { id: login.user.id }, data: { isActive: false } })
	assert.equal((await post('admin/login', credentials)).status, 401)
	await send()
	const wrong = messages.at(-1).code === '000000' ? '111111' : '000000'
	for (let i = 0; i < 5; i++) assert.equal((await post('verify-otp', { phone, code: wrong })).status, 400)
	assert.equal((await verify()).status, 400)
	await reset()
	await send()
	t.mock.timers.tick(121000)
	assert.equal((await verify()).status, 400)
	rejectSms = true
	assert.equal((await send()).status, 503)
	assert.equal(await prisma.phoneOtp.count({ where: { phone } }), 0)
})
