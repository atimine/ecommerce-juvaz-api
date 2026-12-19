import express from 'express'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import prisma from '../src/config/db.js'
import categories from '../src/modules/categories/category.routes.js'
import products from '../src/modules/products/product.routes.js'

for (const [module, model, router] of [
	['categories', 'category', categories],
	['products', 'product', products],
]) {
	test(module + ' public details use only active records by slug', async t => {
		const queries = []
		const original = prisma[model].findFirst
		t.after(() => {
			prisma[model].findFirst = original
		})
		prisma[model].findFirst = async ({ where }) => {
			queries.push(where)
			return where.slug === 'brown-rice' ? { slug: where.slug } : null
		}
		const app = express()
		app.use('/api/' + module, router)
		const server = app.listen(0, '127.0.0.1')
		t.after(() => server.close())
		await once(server, 'listening')
		const base =
			'http://127.0.0.1:' + server.address().port + '/api/' + module + '/'
		const result = await fetch(base + 'brown-rice')
		assert.equal(result.status, 200)
		assert.equal((await result.json()).data.slug, 'brown-rice')
		assert.equal((await fetch(base + 'missing')).status, 404)
		assert.equal((await fetch(base + '42')).status, 404)
		assert.equal((await fetch(base + 'Invalid_slug')).status, 400)
		const filter = { isActive: true }
		if (model === 'product') filter.category = { isActive: true }
		assert.deepEqual(
			queries,
			['brown-rice', 'missing', '42'].map(slug => ({ slug, ...filter })),
		)
	})
}
