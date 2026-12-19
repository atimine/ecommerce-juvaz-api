import express from 'express'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'

test('Swagger serves local assets and covers every mounted API operation', async t => {
	const expected = []
	const { use, listen } = express.application
	t.mock.method(express.application, 'use', function (prefix, router) {
		if (typeof prefix === 'string' && prefix.startsWith('/api/')) {
			for (const { route } of router.stack) {
				if (!route) continue
				const path = (prefix + route.path)
					.replace(/\/$/, '')
					.replace(/:(\w+)/g, '{$1}')
				for (const method of Object.keys(route.methods))
					expected.push(method + ' ' + path)
			}
		}
		return use.apply(this, arguments)
	})
	let server
	t.mock.method(express.application, 'listen', function () {
		server = listen.call(this, 0, '127.0.0.1')
	})
	// Never provision accounts from local credentials during documentation tests.
	process.env.ADMIN_PASSWORD = ''
	await import('../app.js')
	t.after(() => server.close())
	if (!server.listening) await once(server, 'listening')
	const base = 'http://127.0.0.1:' + server.address().port
	const html = await (await fetch(base + '/api-docs')).text()
	assert.match(html, /swagger-ui-bundle.js/)
	for (const file of [
		'swagger-ui.css',
		'swagger-ui-bundle.js',
		'swagger-ui-init.js',
	]) {
		const response = await fetch(base + '/api-docs/' + file)
		assert.equal(response.status, 200)
		if (file === 'swagger-ui-init.js')
			assert.match(await response.text(), /api-docs.json/)
		else await response.body.cancel()
	}
	const { paths } = await (await fetch(base + '/api-docs.json')).json()
	const actual = []
	for (const [path, operations] of Object.entries(paths)) {
		for (const [method, operation] of Object.entries(operations)) {
			const url = (operation.servers?.[0].url ?? '') + path
			actual.push(method + ' ' + url)
			if (operation.security.length) {
				const response = await fetch(base + url.replace(/\{\w+\}/g, '1'), {
					method: method.toUpperCase(),
				})
				assert.equal(response.status, 401, method + ' ' + path)
			}
		}
	}
	assert.deepEqual(actual.sort(), expected.sort())
})
