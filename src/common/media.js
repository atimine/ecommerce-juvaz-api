import { randomUUID } from 'node:crypto'
import { mkdir, unlink, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import { z } from 'zod'

export const gallery = { orderBy: [{ isPrimary: 'desc' }, { position: 'asc' }, { id: 'asc' }] }

export async function removeImage(url) {
	if (!/^\/uploads\/(products|variants|banners)\/[a-f0-9-]{36}\.webp$/.test(url)) return
	await unlink('.' + url).catch(error => {
		if (error.code !== 'ENOENT') console.error(error)
	})
}

export async function storeImage(file, folder, persist) {
	let buffer
	try {
		const image = sharp(file.buffer, { limitInputPixels: 20000000 })
		const { format } = await image.metadata()
		if (!['jpeg', 'png', 'webp'].includes(format)) throw new Error('Unsupported format')
		buffer = await image.rotate().resize({
			width: folder === 'banners' ? 2400 : 1200, height: 1200,
			fit: 'inside', withoutEnlargement: true,
		}).webp({ quality: 85 }).toBuffer()
	} catch {
		throw new z.ZodError([{ code: 'custom', path: ['image'], message: 'A valid JPEG, PNG or WebP image is required' }])
	}
	const url = `/uploads/${folder}/${randomUUID()}.webp`
	await mkdir('uploads/' + folder, { recursive: true })
	await writeFile('.' + url, buffer, { flag: 'wx' })
	try {
		return await persist(url)
	} catch (error) {
		await removeImage(url)
		throw error
	}
}
