import { gallery } from '../../common/media.js'

export const publicFilter = {
	isActive: true,
	category: { isActive: true },
}

export const publicInclude = {
	category: true,
	variants: {
		include: { images: gallery },
		where: { isActive: true },
	},
	images: { orderBy: { position: 'asc' } },
}
