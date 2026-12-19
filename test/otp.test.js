import { testDatabase } from './database-helper.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import express from 'express'
import 'dotenv/config'

test('Customer OTP, admin passwords and replay protection', { skip: !process.env.OTP_TEST_DATABASE_URL }, async t => {
	const prisma = await testDatabase(t)
	const { default: routes } = await import('../src/modules/auth/auth.routes.js')
	const { default: adminRoutes } = await import('../src/modules/admin/admin.routes.js')
	const { bootstrapAdmin } = await import('../src/modules/admin/bootstrap.js')
	Object.assign(process.env, {
		NODE_ENV: 'test', SMS_MOCK: 'false', ESKIZ_TEST_MODE: 'false', ESKIZ_AUTH_URL: '', ESKIZ_SEND_URL: '',
		ESKIZ_EMAIL: 'test', ESKIZ_PASSWORD: 'fake', ESKIZ_FROM: 'test',
		ESKIZ_TEMPLATE: 'Code {code}', JWT_SECRET: randomBytes(32).toString('hex'),
	})
	const app = express()
	app.use(express.json(), routes)
	app.use('/admin', adminRoutes)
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
	assert.ok(customer.refreshToken)
	assert.equal((await post('refresh', { refreshToken: customer.refreshToken })).status, 200)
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
	assert.equal(await prisma.user.count({ where: { role: 'SUPER_ADMIN' } }), 0)
	await Promise.all([bootstrapAdmin(config), bootstrapAdmin(config)])
	assert.equal(await prisma.user.count({ where: { role: 'SUPER_ADMIN' } }), 1)
	const admin = await prisma.user.findFirst({ where: { role: 'SUPER_ADMIN' } })
	assert.equal(admin.phoneVerifiedAt, null)
	await bootstrapAdmin({ ...config, ADMIN_PASSWORD: 'ChangedPassword' })
	assert.equal((await prisma.user.findUnique({ where: { id: account.id } })).role, 'CUSTOMER')
	await prisma.user.update({ where: { id: account.id }, data: { passwordHash: admin.passwordHash } })
	assert.equal((await post('admin/login', { ...credentials, email: account.email })).status, 401)
	const login = await post('admin/login', credentials)
	assert.ok(login.token)
	assert.ok(login.refreshToken)
	assert.equal(login.user.role, 'SUPER_ADMIN')
	await t.test('Only super admins can manage dashboard accounts', async () => {
		async function manage(method, path, token, body) {
			const response = await request('http://127.0.0.1:' + server.address().port + '/admin/' + path, {
				method, body: JSON.stringify(body),
				headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
			})
			const result = await response.json()
			assert.ok(!JSON.stringify(result).includes('passwordHash'))
			return { status: response.status, ...result }
		}
		const staff = { firstName: 'Ali', lastName: 'Karimov', email: 'staff@example.com', password: 'StaffExample123' }
		const create = data => manage('POST', 'admins', login.token, data)
		assert.equal((await create({ ...staff, role: 'CUSTOMER' })).status, 400)
		const created = await create(staff)
		assert.equal(created.status, 201)
		assert.equal(created.data.role, 'ADMIN')
		assert.equal((await create(staff)).status, 409)
		const path = 'admins/' + created.data.id
		const patch = (path, data) => manage('PATCH', path, login.token, data)
		assert.equal((await patch(path, { role: 'CUSTOMER' })).status, 400)
		assert.equal((await patch(path, { firstName: 'Alim' })).data.firstName, 'Alim')
		assert.equal((await patch('admins/' + admin.id + '/status', { isActive: false })).status, 403)
		assert.equal((await patch('admins/' + admin.id, { role: 'ADMIN' })).status, 403)
		assert.equal((await manage('DELETE', 'admins/' + admin.id, login.token)).status, 403)
		for (const method of ['GET', 'DELETE']) {
			assert.equal((await manage(method, 'admins/' + customer.user.id, login.token)).status, 404)
		}
		assert.equal((await patch('admins/' + customer.user.id, { firstName: 'Test' })).status, 404)
		const list = await manage('GET', 'admins?search=Alim', login.token)
		assert.deepEqual(list.data.map(u => u.id), [created.data.id])
		const signIn = () => post('admin/login', { email: staff.email, password: staff.password })
		const regular = await signIn()
		assert.equal(regular.user.role, 'ADMIN')
		const courier = { ...staff, email: 'courier@example.com', role: 'COURIER' }
		const driver = await create(courier)
		assert.equal(driver.data.role, 'COURIER')
		const driverPath = 'admins/' + driver.data.id
		assert.equal((await patch(driverPath, { firstName: 'Amir' })).data.role, 'COURIER')
		const filtered = await manage('GET', 'admins?role=COURIER', login.token)
		assert.deepEqual(filtered.data.map(row => row.id), [driver.data.id])
		assert.equal((await manage('GET', 'admins?role=CUSTOMER', login.token)).status, 400)
		const driverLogin = await post('admin/login', { email: courier.email, password: courier.password })
		assert.equal(driverLogin.user.role, 'COURIER')
		for (const token of [regular.token, customer.token, driverLogin.token]) {
			assert.equal((await manage('GET', path, token)).status, 403)
			assert.equal((await manage('DELETE', path, token)).status, 403)
			assert.equal((await manage('GET', 'admins', token)).status, 403)
			assert.equal((await manage('POST', 'admins', token, staff)).status, 403)
			assert.equal((await manage('PATCH', path, token, staff)).status, 403)
			assert.equal((await manage('PATCH', path + '/status', token, { isActive: false })).status, 403)
		}
		const owner = await create({ ...staff, role: 'SUPER_ADMIN', email: 'second@example.com' })
		assert.equal(owner.data.role, 'SUPER_ADMIN')
		const ownerPath = 'admins/' + owner.data.id
		assert.equal((await manage('GET', ownerPath, login.token)).data.role, 'SUPER_ADMIN')
		assert.equal((await patch(ownerPath, { role: 'ADMIN' })).data.role, 'ADMIN')
		assert.equal((await patch(driverPath, { role: 'SUPER_ADMIN' })).data.role, 'SUPER_ADMIN')
		for (const target of [ownerPath, driverPath]) {
			assert.equal((await manage('DELETE', target, login.token)).status, 200)
			assert.equal((await manage('GET', target, login.token)).status, 404)
		}
		assert.equal((await manage('GET', 'admins', driverLogin.token)).status, 401)
		for (const token of [regular.token, login.token]) {
			assert.equal((await manage('GET', 'customers', token)).status, 200)
		}
		assert.equal((await patch(path + '/status', { isActive: false })).data.isActive, false)
		assert.equal((await manage('GET', 'customers', regular.token)).status, 401)
		assert.equal((await signIn()).status, 401)
		assert.equal((await patch(path + '/status', { isActive: true })).data.isActive, true)
		assert.equal((await post('refresh', { refreshToken: regular.refreshToken })).status, 401)
		const beforeReset = await signIn()
		assert.equal((await patch(path, { password: 'UpdatedPassword123' })).status, 200)
		assert.equal((await post('refresh', { refreshToken: beforeReset.refreshToken })).status, 401)
		assert.equal((await signIn()).status, 401)
		staff.password = 'UpdatedPassword123'
		assert.ok((await signIn()).token)
	})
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
