import assert from 'node:assert/strict'
import test from 'node:test'
import smsService from '../src/modules/auth/eskiz.js'

test('SMS mock is local to development and cannot bypass production delivery', async t => {
	const env = { ...process.env }
	t.after(() => {
		process.env = env
	})
	Object.assign(process.env, {
		NODE_ENV: 'development',
		SMS_MOCK: 'true',
		ESKIZ_TEST_MODE: 'false',
		ESKIZ_EMAIL: 'test',
		ESKIZ_PASSWORD: 'fake',
		ESKIZ_FROM: '4546',
		ESKIZ_AUTH_URL: 'https://example.invalid/auth',
		ESKIZ_SEND_URL: 'https://example.invalid/send',
	})
	const log = t.mock.method(console, 'log', () => {})
	const request = t.mock.method(globalThis, 'fetch', async url =>
		url.endsWith('/auth')
			? Response.json({ data: { token: 'fake' } })
			: Response.json({ status: 'waiting' }),
	)
	const send = () => smsService.send('+998901111111', 'Code 123456')
	assert.equal(await send(), true)
	assert.match(log.mock.calls[0].arguments[0], /Code 123456/)
	process.env.SMS_MOCK = 'false'
	delete process.env.ESKIZ_PASSWORD
	await send()
	assert.equal(request.mock.callCount(), 0)
	process.env.NODE_ENV = 'production'
	process.env.SMS_MOCK = 'true'
	await assert.rejects(send(), /Missing Eskiz configuration/)
	process.env.ESKIZ_PASSWORD = 'fake'
	await send()
	assert.deepEqual(
		request.mock.calls.map(c => c.arguments[0]),
		[process.env.ESKIZ_AUTH_URL, process.env.ESKIZ_SEND_URL],
	)
	assert.equal(log.mock.callCount(), 2)
	process.env.ESKIZ_TEST_MODE = 'true'
	process.env.SMS_MOCK = 'false'
	await assert.rejects(send(), /requires development/)
	assert.equal(request.mock.callCount(), 2)
	process.env.NODE_ENV = 'development'
	await send()
	const body = JSON.parse(request.mock.calls.at(-1).arguments[1].body)
	assert.equal(body.message, 'This is test from Eskiz')
	assert.match(log.mock.calls.at(-1).arguments[0], /Code 123456/)
})
