import db from '../../config/db.js'
import { endpoint, id } from '../../common/endpoint.js'
import { removeImage, storeImage } from '../../common/media.js'
import { updateImageSchema } from './product.validation.js'

function scope(params) {
	const productId = id.parse(params.id)
	if (!params.variantId) {
		return { model: 'productImage', folder: 'products', parent: { productId },
			where: { productId }, owner: { id: productId } }
	}
	const variantId = id.parse(params.variantId)
	return { model: 'variantImage', folder: 'variants', parent: { variantId },
		where: { variantId, variant: { productId } }, owner: { id: variantId, productId } }
}

export const uploadProductImage = endpoint(async req => {
	const { model, folder, parent, owner } = scope(req.params)
	const table = req.params.variantId ? db.productVariant : db.product
	await table.findUniqueOrThrow({ where: owner, select: { id: true } })
	const data = await storeImage(req.file, folder, url => db[model].create({ data: { ...parent, url } }))
	return { data }
}, 201)

export const updateProductImage = endpoint(async req => {
	const { model, where } = scope(req.params)
	const imageId = id.parse(req.params.imageId)
	const changes = updateImageSchema.parse(req.body)
	const data = await db.$transaction(async tx => {
		if (changes.isPrimary) {
			await tx[model].updateMany({ where: { ...where, isPrimary: true }, data: { isPrimary: false } })
		}
		return tx[model].update({ where: { id: imageId, ...where }, data: changes })
	}, { isolationLevel: 'Serializable' })
	return { data }
})

export const deleteProductImage = endpoint(async req => {
	const { model, where } = scope(req.params)
	const image = await db[model].delete({ where: { id: id.parse(req.params.imageId), ...where } })
	await removeImage(image.url)
	return { message: 'Image deleted successfully' }
})
