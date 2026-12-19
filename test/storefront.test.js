import bcrypt from 'bcrypt'
import express from 'express'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { access, readFile } from 'node:fs/promises'
import test from 'node:test'
import sharp from 'sharp'
import { testDatabase } from './database-helper.js'

test(
	'Storefront content',
	{ skip: !process.env.OTP_TEST_DATABASE_URL },
	async t => {
		const db = await testDatabase(t)
		process.env.JWT_SECRET = randomBytes(32).toString('hex')
		const { issueSession } = await import('../src/modules/auth/refresh.js')
		const app = express()
		app.use(express.json())
		app.use(
			'/users',
			(await import('../src/modules/users/user.routes.js')).default,
		)
		app.use(
			'/orders',
			(await import('../src/modules/orders/order.routes.js')).default,
		)
		app.use(
			'/auth',
			(await import('../src/modules/auth/auth.routes.js')).default,
		)
		app.use(
			'/cart',
			(await import('../src/modules/cart/cart.routes.js')).default,
		)
		app.use(
			'/inventory',
			(await import('../src/modules/inventory/inventory.routes.js')).default,
		)
		for (const [module, file] of [
			['products', 'product'],
			['admin', 'admin'],
			['banners', 'banner'],
			['wishlist', 'wishlist'],
		]) {
			app.use(
				'/' + module,
				(await import('../src/modules/' + module + '/' + file + '.routes.js'))
					.default,
			)
		}
		const server = app.listen(0, '127.0.0.1')
		t.after(() => server.close())
		await once(server, 'listening')
		const base = 'http://127.0.0.1:' + server.address().port
		async function api(method, path, token, body, status = 200) {
			const headers = token ? { Authorization: 'Bearer ' + token } : {}
			if (body && !(body instanceof FormData)) {
				headers['Content-Type'] = 'application/json'
				body = JSON.stringify(body)
			}
			const response = await fetch(base + path, { method, headers, body })
			const text = await response.text()
			assert.equal(response.status, status, method + ' ' + path + ' ' + text)
			return JSON.parse(text).data
		}
		const get = (path, token) => api('GET', path, token)
		const user = async role =>
			(await issueSession((await db.user.create({ data: { role } })).id)).token
		const admin = await user('ADMIN')
		const customer = await user('CUSTOMER')
		const other = await user('CUSTOMER')
		await t.test(
			'Couriers sign in and can only read dashboard orders',
			async () => {
				const email = 'courier@example.com'
				const password = 'TestCourier123'
				const account = await db.user.create({
					data: {
						role: 'COURIER',
						email,
						passwordHash: await bcrypt.hash(password, 4),
					},
				})
				const response = await fetch(base + '/auth/admin/login', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ email, password }),
				})
				assert.equal(response.status, 200)
				const { token: courier, user: current } = await response.json()
				assert.equal(current.role, 'COURIER')
				const order = await db.order.create({
					data: {
						customerName: 'Test Customer',
						customerEmail: 'buyer@example.com',
						customerPhone: '+998000000000',
						shippingAddress: { city: 'Toshkent' },
						subtotal: 100,
						total: 100,
						currency: 'UZS',
						items: {
							create: {
								productName: 'Oil',
								variantName: '1L',
								sku: 'TEST',
								quantity: 1,
								unitPrice: 100,
								total: 100,
							},
						},
					},
				})
				const path = '/orders/admin/' + order.id
				const [listed] = await get('/orders/admin?status=PENDING', courier)
				const detail = await get(path, courier)
				assert.deepEqual(detail, listed)
				assert.equal(detail.items.length, 1)
				assert.equal(detail.customerPhone, order.customerPhone)
				assert.ok(!('customerEmail' in detail) && !('userId' in detail))
				assert.equal(
					(await get(path, admin)).customerEmail,
					order.customerEmail,
				)
				await api('GET', path, customer, undefined, 403)
				await api(
					'PATCH',
					path + '/status',
					courier,
					{ status: 'CONFIRMED' },
					403,
				)
				await api('PATCH', '/orders/' + order.id + '/cancel', courier, {}, 403)
				await api('POST', '/orders/checkout', courier, {}, 403)
				for (const url of [
					'/admin/dashboard',
					'/admin/customers',
					'/admin/products',
					'/admin/admins',
					'/admin/banners',
					'/admin/reviews',
					'/inventory',
					'/wishlist',
					'/users/me',
					'/cart',
					'/orders',
				]) {
					await api('GET', url, courier, undefined, 403)
				}
				assert.equal((await get(path, courier)).status, 'PENDING')
				await db.user.update({
					where: { id: account.id },
					data: { isActive: false },
				})
				await api('GET', path, courier, undefined, 401)
			},
		)
		const name = { en: 'Oil', uz: 'Yog‘', ru: 'Масло' }
		const category = await db.category.create({ data: { name, slug: 'oils' } })
		const product = await api(
			'POST',
			'/products',
			admin,
			{
				name,
				slug: 'oil',
				categoryId: category.id,
				variants: ['A', 'B'].map(sku => ({
					name,
					price: 100,
					sku,
					images: [{ url: 'https://example.org/' + sku, isPrimary: true }],
				})),
			},
			201,
		)
		const png = await sharp({
			create: { width: 20, height: 15, channels: 3, background: 'green' },
		})
			.png()
			.toBuffer()
		function image(buffer = png) {
			const data = new FormData()
			data.set('image', new Blob([buffer], { type: 'image/png' }), 'image.png')
			return data
		}
		await t.test(
			'Profile form saves contact details privately and protects verified phones',
			async () => {
				const path = '/users/me'
				const initial = await get(path, customer)
				assert.equal(initial.fullName, null)
				assert.equal(initial.cartItemCount, 0)
				assert.equal(initial.isPhoneVerified, false)
				const phone = '+998000000000'
				await db.user.update({
					where: { id: initial.id },
					data: {
						phone,
						phoneVerifiedAt: new Date(),
						cart: {
							create: {
								items: {
									create: { variantId: product.variants[0].id, quantity: 3 },
								},
							},
						},
					},
				})
				const form = {
					fullName: ' Aziza   Karimova Ali ',
					email: 'Aziza@Example.com',
					gender: 'FEMALE',
					address: 'Toshkent, Chilonzor',
					latitude: 41.29,
					longitude: 69.21,
				}
				const saved = await api('PATCH', path, customer, form)
				assert.equal(saved.fullName, 'Aziza Karimova Ali')
				assert.equal(saved.lastName, 'Karimova Ali')
				assert.equal(saved.email, 'aziza@example.com')
				assert.equal(saved.cartItemCount, 3)
				assert.equal(saved.phone, phone)
				assert.equal(saved.isPhoneVerified, true)
				assert.ok(!('passwordHash' in saved) && !('cart' in saved))
				for (const key of ['gender', 'address', 'latitude', 'longitude'])
					assert.equal(saved[key], form[key])
				assert.deepEqual(await get(path, customer), saved)
				assert.equal((await get(path, other)).address, null)
				await api('PATCH', path, other, { email: saved.email }, 409)
				await api('PATCH', path, admin, { email: saved.email }, 403)
				for (const body of [
					{ phone },
					{ role: 'ADMIN' },
					{ fullName: 'Ali' },
					{ email: 'bad' },
					{ latitude: 10 },
					{ longitude: null, latitude: 12 },
					{ latitude: 91, longitude: 0 },
				]) {
					await api('PATCH', path, customer, body, 400)
				}
				const cleared = await api('PATCH', path, customer, {
					email: '',
					address: '',
					longitude: null,
					latitude: null,
				})
				assert.equal(cleared.email, null)
				assert.equal(cleared.address, null)
				assert.equal(cleared.latitude, null)
				assert.equal(cleared.fullName, saved.fullName)
			},
		)
		await t.test(
			'Wishlists are customer-only, private, duplicate-safe and respect catalog visibility',
			async () => {
				const path = '/wishlist/' + product.id
				const ids = token => get('/wishlist/ids', token)
				await api('PUT', path, admin, undefined, 403)
				await api('GET', '/wishlist', await user('SUPER_ADMIN'), undefined, 403)
				await api('PUT', '/wishlist/invalid', customer, undefined, 400)
				await api('PUT', '/wishlist/99999', customer, undefined, 404)
				await Promise.all([
					api('PUT', path, customer),
					api('PUT', path, customer),
				])
				assert.deepEqual(await ids(customer), [product.id])
				assert.deepEqual(await ids(other), [])
				const [saved] = await get('/wishlist', customer)
				assert.equal(saved.id, product.id)
				assert.equal(saved.variants.length, 2)
				assert.equal(saved.reviewCount, 0)
				assert.ok(saved.savedAt)
				await api('PUT', path, other)
				await api('DELETE', path, other)
				assert.deepEqual(await ids(customer), [product.id])
				const second = await db.product.create({
					data: { name, slug: 'second', categoryId: category.id },
				})
				await api('PUT', '/wishlist/' + second.id, customer)
				assert.equal(
					(await get('/wishlist?page=2&limit=1', customer))[0].id,
					product.id,
				)
				await db.product.update({
					where: { id: second.id },
					data: { isActive: false },
				})
				assert.deepEqual(await ids(customer), [product.id])
				await db.category.update({
					where: { id: category.id },
					data: { isActive: false },
				})
				assert.deepEqual(await get('/wishlist', customer), [])
				await api('PUT', path, other, undefined, 404)
				await db.category.update({
					where: { id: category.id },
					data: { isActive: true },
				})
				await api('PUT', path, other)
				assert.equal((await api('DELETE', '/wishlist', customer)).count, 2)
				assert.deepEqual(await ids(customer), [])
				assert.deepEqual(await ids(other), [product.id])
			},
		)
		await t.test(
			'Variant galleries stay independent from siblings and product images',
			async () => {
				const [a, b] = product.variants
				const path = '/products/' + product.id
				const gallery = path + '/variants/' + a.id + '/images'
				await api('POST', gallery, customer, image(), 403)
				await api('POST', gallery, admin, image('bad'), 400)
				const uploaded = await api('POST', gallery, admin, image(), 201)
				assert.equal(
					(await sharp(await readFile('.' + uploaded.url)).metadata()).format,
					'webp',
				)
				await api('PATCH', gallery + '/' + uploaded.id, admin, {
					isPrimary: true,
					position: 3,
				})
				await api(
					'DELETE',
					path + '/variants/' + b.id + '/images/' + uploaded.id,
					admin,
					undefined,
					404,
				)
				await api(
					'PATCH',
					'/products/999/variants/' + a.id + '/images/' + uploaded.id,
					admin,
					{ position: 1 },
					404,
				)
				const main = await api('POST', path + '/images', admin, image(), 201)
				await api('PATCH', path + '/images/' + main.id, admin, {
					isPrimary: true,
				})
				for (const item of [
					await get('/products/oil'),
					await get('/admin' + path, admin),
				]) {
					assert.deepEqual(
						item.variants.find(v => v.id === a.id).images.map(i => i.isPrimary),
						[true, false],
					)
					assert.equal(
						item.variants.find(v => v.id === b.id).images[0].isPrimary,
						true,
					)
					assert.deepEqual(
						item.images.map(i => i.id),
						[main.id],
					)
				}
				await api('DELETE', gallery + '/' + uploaded.id, admin)
				await api('DELETE', path + '/images/' + main.id, admin)
				await assert.rejects(access('.' + uploaded.url), { code: 'ENOENT' })
			},
		)
		await t.test(
			'Customer review ownership, rating summary and moderation',
			async () => {
				const path = '/products/oil/reviews'
				await api('POST', path, admin, { rating: 5 }, 403)
				await api('POST', path, customer, { rating: 6 }, 400)
				const first = await api(
					'POST',
					path,
					customer,
					{ rating: 5, comment: 'Great!' },
					201,
				)
				await api('POST', path, customer, { rating: 4 }, 409)
				const second = await api('POST', path, other, { rating: 2 }, 201)
				assert.equal((await get('/products/oil')).averageRating, 3.5)
				assert.equal((await get('/products'))[0].reviewCount, 2)
				assert.deepEqual(Object.keys((await get(path))[0].user), ['firstName'])
				await api('PATCH', path + '/' + first.id, other, { rating: 1 }, 404)
				await api('PATCH', path + '/' + first.id, customer, { rating: 4 })
				assert.equal(
					(await get('/admin/reviews?productId=' + product.id, admin)).length,
					2,
				)
				await api('DELETE', '/admin/reviews/' + second.id, admin)
				await api('DELETE', path + '/' + first.id, customer)
				assert.equal((await get('/products/oil')).averageRating, null)
			},
		)
		await t.test(
			'Banners support drafts, publishing, ordering and image replacement',
			async () => {
				const path = '/admin/banners'
				await api('POST', path, customer, { title: name }, 403)
				await api(
					'POST',
					path,
					admin,
					{ title: name, link: 'javascript:alert(1)' },
					400,
				)
				const draft = await api(
					'POST',
					path,
					admin,
					{ title: name, position: 2 },
					201,
				)
				const url = path + '/' + draft.id
				assert.equal((await get(path, admin)).length, 1)
				await api('PATCH', url, admin, { isActive: true })
				assert.deepEqual(await get('/banners'), [])
				const uploaded = await api('PUT', url + '/image', admin, image())
				assert.equal((await get('/banners'))[0].imageUrl, uploaded.imageUrl)
				const next = await api(
					'POST',
					path,
					admin,
					{
						title: name,
						imageUrl: 'https://example.org/banner',
						isActive: true,
					},
					201,
				)
				assert.deepEqual(
					(await get('/banners')).map(i => i.id),
					[next.id, draft.id],
				)
				const replacement = await api('PUT', url + '/image', admin, image())
				await assert.rejects(access('.' + uploaded.imageUrl), {
					code: 'ENOENT',
				})
				await api('PATCH', url, admin, { isActive: false })
				assert.equal((await get('/banners')).length, 1)
				await api('DELETE', url, admin)
				await assert.rejects(access('.' + replacement.imageUrl), {
					code: 'ENOENT',
				})
			},
		)
	},
)
