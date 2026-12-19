import { randomBytes } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import db from '../src/config/db.js'

const catalog = [
	['sesame', 'Kunjut', 'Sesame', 'Кунжутное', 39000, 'b57832'],
	['walnut', 'Yong‘oq', 'Walnut', 'Ореховое', 65000, '804831'],
	['flax', 'Zig‘ir', 'Flaxseed', 'Льняное', 32000, '566c93'],
	['pumpkin', 'Qovoq urug‘i', 'Pumpkin Seed', 'Тыквенное', 59000, '466244'],
	['almond', 'Bodom', 'Almond', 'Миндальное', 74000, 'b86c56'],
	['olive', 'Zaytun', 'Olive', 'Оливковое', 48000, '777936'],
	['sunflower', 'Kungaboqar', 'Sunflower', 'Подсолнечное', 18000, 'ca8d1a'],
	['coconut', 'Kokos', 'Coconut', 'Кокосовое', 45000, '32736e'],
	['grape', 'Uzum danagi', 'Grape Seed', 'Виноградное', 55000, '77546e'],
	['apricot', 'O‘rik danagi', 'Apricot Kernel', 'Абрикосовое', 62000, 'cd6931'],
]
const names = ['Aziza Karimova', 'Bekzod Aliyev', 'Madina Sobirova', 'Jasur Rahimov',
	'Nilufar Nazarova', 'Sardor Umarov', 'Dilnoza Ergasheva', 'Temur Qodirov',
	'Zarina Ismoilova', 'Otabek Xasanov']
const cities = ['Toshkent', 'Samarqand', 'Buxoro', 'Namangan', 'Andijon',
	'Farg‘ona', 'Qarshi', 'Jizzax', 'Navoiy', 'Urganch']
const statuses = ['PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPED', 'DELIVERED',
	'CANCELLED', 'DELIVERED', 'SHIPPED', 'DELIVERED', 'CONFIRMED']

async function imageFor(slug, label, color) {
	const url = '/uploads/products/' + slug + '.webp'
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640">
		<rect width="640" height="640" fill="#faf6ec"/>
		<circle cx="320" cy="315" r="246" fill="#${color}" opacity=".14"/>
		<ellipse cx="320" cy="563" rx="145" ry="16" fill="#30200e" opacity=".12"/>
		<path d="M276 94H364V176Q364 198 405 216Q432 228 432 264V530Q432 562 400 562H240Q208 562 208 530V264Q208 228 235 216Q276 198 276 176Z" fill="#563013"/>
		<rect x="267" y="62" width="106" height="76" rx="10" fill="#23261d"/>
		<rect x="221" y="248" width="14" height="286" rx="7" fill="#fff" opacity=".16"/>
		<rect x="208" y="278" width="224" height="198" fill="#fffaf0"/>
		<rect x="208" y="424" width="224" height="52" fill="#${color}"/>
		<g text-anchor="middle" x="320" font-family="Arial" fill="#302414">
		<text x="320" y="338" font-size="32" letter-spacing="4">JUVAZ</text>
		<text x="320" y="390" font-size="22">${label} Oil</text>
		<text x="320" y="456" fill="white" font-size="16" letter-spacing="3">SAMPLE</text></g></svg>`
	const data = await sharp(Buffer.from(svg)).webp().toBuffer()
	await writeFile('.' + url, data, { flag: 'wx' }).catch(error => {
		if (error.code !== 'EEXIST') throw error
	})
	return url
}

async function seed(tx) {
	for (const [i, [key, uz, en, ru, price, color]] of catalog.entries()) {
		const slug = 'demo-' + key + '-oil'
		const orderNumber = 'JUVAZ-DEMO-' + (1001 + i)
		if (await tx.order.findUnique({ where: { orderNumber } })) continue
		const image = await imageFor(slug, en, color)
		const name = { uz: uz + ' yog‘i', en: en + ' Oil', ru: ru + ' масло' }
		const category = await tx.category.create({ data: {
			slug: slug + 's', image, name: { uz: uz + ' yog‘lari', en: en + ' Oils', ru: ru + ' масло' },
		} })
		const product = await tx.product.create({ data: {
			slug, categoryId: category.id, name, isFeatured: i % 2 === 0,
			description: { uz: 'Sovuq usulda siqilgan ' + name.uz.toLowerCase(),
				en: 'Cold-pressed ' + name.en.toLowerCase(), ru: name.ru + ' холодного отжима' },
			images: { create: { url: image, alt: name, isPrimary: true } },
			variants: { create: [100, 250].map((ml, j) => ({
				name: { uz: ml + ' ml', ru: ml + ' мл', en: ml + ' ml' },
				sku: 'DEMO-' + key.toUpperCase() + '-' + ml, price: j ? price * 2 : price,
				discountPrice: !j && i % 2 === 0 ? price - 3000 : null, stock: 4 + i * 5 + j,
			})) },
		}, include: { variants: { orderBy: { price: 'asc' } } } })
		const [firstName, lastName] = names[i].split(' ')
		const city = cities[i]
		const shippingAddress = { country: 'Uzbekistan', region: ['Qashqadaryo', 'Jizzax', 'Navoiy', 'Xorazm'][i - 6] ?? city,
			city, street: 'Namuna ko‘chasi, ' + (10 + i), postalCode: String(100000 + i * 10000) }
		// Fictional 00 prefix. Never assign a reachable subscriber number.
		const phone = '+99800000000' + i
		const createdAt = new Date(Date.now() - (i * 2 + 1) * 86400000)
		const user = await tx.user.create({ data: {
			firstName, lastName, phone, email: 'juvaz-demo-' + i + '@example.invalid',
			createdAt, addresses: { create: { ...shippingAddress, isDefault: true } },
			cart: { create: { items: { create: { variantId: product.variants[1].id, quantity: 1 + i % 2 } } } },
		} })
		await tx.phoneOtp.create({ data: { phone, digest: randomBytes(32).toString('hex'),
			sentAt: createdAt, expiresAt: new Date(+createdAt + 120000) } })
		const variant = product.variants[i % 2]
		const quantity = 1 + i % 3
		const unitPrice = variant.discountPrice ?? variant.price
		const subtotal = unitPrice.mul(quantity)
		await tx.order.create({ data: {
			orderNumber, userId: user.id, createdAt, status: statuses[i],
			customerPhone: phone, customerName: names[i], customerEmail: user.email, shippingAddress,
			paymentMethod: 'CASH_ON_DELIVERY', paymentStatus: statuses[i] === 'DELIVERED' ? 'PAID' : 'PENDING',
			currency: 'UZS', subtotal, total: subtotal,
			items: { create: { variantId: variant.id, sku: variant.sku, productName: name.uz,
				variantName: variant.name.uz, quantity, unitPrice, total: subtotal } },
		} })
	}
}

const sampleReviews = {
	'black-seed-oil': [4, 'Qora sedana yog‘ining hidi kuchli, kichik shishasi qulay.'],
	'demo-sesame-oil': [5, 'Kunjut yog‘ini salatga qo‘shdim. Bir necha tomchisi ham yetarli.'],
	'demo-walnut-oil': [4, 'Yong‘oq ta’mi yaxshi seziladi. Kattaroq hajmi ham bo‘lsa yaxshi edi.'],
	'demo-flax-oil': [3, 'Zig‘ir yog‘ining ta’mi biroz achchiqroq ekan.'],
	'demo-pumpkin-oil': [5, 'Qovoq urug‘i yog‘i sabzavotli sho‘rvaga juda mos tushdi.'],
	'demo-almond-oil': [4, 'Bodomning mayin hidi yoqdi, qopqog‘i biroz qattiq ochiladi.'],
	'demo-olive-oil': [5, 'Zaytun yog‘ini limon bilan aralashtirib salatga ishlatdim.'],
	'demo-sunflower-oil': [4, 'Kungaboqar yog‘ining hidi bolaligimni eslatdi.'],
	'demo-coconut-oil': [3, 'Kokos yog‘i salqin joyda qotib qoldi. Keng og‘izli idish qulayroq bo‘lardi.'],
	'demo-grape-oil': [4, 'Uzum danagi yog‘i yengil, salatning o‘z ta’mini bosib ketmaydi.'],
	'demo-apricot-oil': [5, 'O‘rik danagi yog‘ining hidi yoqimli. Shishasi yaxshi qadoqlangan.'],
}

async function seedReviews(tx) {
	const products = await tx.product.findMany({
		where: { reviews: { none: {} } }, select: { id: true, slug: true }, orderBy: { id: 'asc' },
	})
	if (!products.length) return 0
	const customers = await tx.user.findMany({
		where: { role: 'CUSTOMER', email: { in: names.map((_, i) => 'juvaz-demo-' + i + '@example.invalid') } },
		select: { id: true }, orderBy: { id: 'asc' },
	})
	if (!customers.length) throw new Error('Run npm run seed to create demo customers first')
	const data = products.map(({ id, slug }, i) => {
		const [rating, text] = Object.hasOwn(sampleReviews, slug)
			? sampleReviews[slug] : [4, 'Qadoqlanishi yaxshi, mahsulot tavsifga mos.']
		return { productId: id, userId: customers[i % customers.length].id, rating, comment: '[Demo] ' + text }
	})
	return (await tx.review.createMany({ data, skipDuplicates: true })).count
}

try {
	if (process.env.NODE_ENV === 'production' || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.DATABASE_URL).hostname)) {
		throw new Error('Demo data is for local development only')
	}
	const reviewsOnly = process.argv.includes('--reviews-only')
	if (!reviewsOnly) {
		await mkdir('uploads/products', { recursive: true })
		await db.$transaction(seed, { timeout: 30000 })
	}
	console.log('Demo reviews added:', await db.$transaction(seedReviews))
	if (!reviewsOnly) {
		for (const model of ['user', 'phoneOtp', 'address', 'category', 'product', 'productVariant',
			'productImage', 'cart', 'cartItem', 'order', 'orderItem', 'review']) {
			console.log(model, await db[model].count())
		}
	}
} finally {
	await db.$disconnect()
}
