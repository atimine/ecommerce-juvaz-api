import { z } from 'zod'
import db from '../../config/db.js'
import { localizedString } from '../../common/validators/localization.js'
import { endpoint, id } from '../../common/endpoint.js'
import { removeImage, storeImage } from '../../common/media.js'

const webUrl = z.url({ protocol: /^https?$/ })
export const bannerSchema = z.strictObject({
	title: localizedString,
	subtitle: localizedString.optional(),
	buttonText: localizedString.optional(),
	link: z.union([webUrl, z.string().regex(/^\/(?!\/)[^\\\s]*$/)]).nullable().optional(),
	imageUrl: webUrl.optional(),
	position: z.number().int().min(0).max(2147483647).optional(),
	isActive: z.boolean().optional(),
})
export const editBannerSchema = bannerSchema.partial().extend({
	subtitle: localizedString.nullable().optional(),
	buttonText: localizedString.nullable().optional(),
}).refine(data => Object.keys(data).length > 0)

const orderBy = [{ position: 'asc' }, { id: 'asc' }]
export const publicBanners = endpoint(async () => ({
	data: await db.banner.findMany({ where: { isActive: true, imageUrl: { not: null } }, orderBy }),
}))
export const adminBanners = endpoint(async () => ({ data: await db.banner.findMany({ orderBy }) }))
export const createBanner = endpoint(async req => ({
	data: await db.banner.create({ data: bannerSchema.parse(req.body) }),
}), 201)

async function changeBanner(bannerId, data) {
	const { previous, banner } = await db.$transaction(async tx => {
		const [previous] = await tx.$queryRaw`SELECT "imageUrl" FROM "Banner" WHERE id = ${bannerId} FOR UPDATE`
		const banner = await tx.banner.update({ where: { id: bannerId }, data })
		return { previous, banner }
	})
	if (previous.imageUrl !== banner.imageUrl) await removeImage(previous.imageUrl)
	return banner
}

export const updateBanner = endpoint(async req => ({
	data: await changeBanner(id.parse(req.params.id), editBannerSchema.parse(req.body)),
}))
export const uploadBanner = endpoint(async req => {
	const bannerId = id.parse(req.params.id)
	return { data: await storeImage(req.file, 'banners', imageUrl => changeBanner(bannerId, { imageUrl })) }
})
export const deleteBanner = endpoint(async req => {
	const banner = await db.banner.delete({ where: { id: id.parse(req.params.id) } })
	await removeImage(banner.imageUrl)
	return { data: { id: banner.id } }
})
