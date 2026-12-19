import { z } from 'zod'

export const id = z.coerce.number().int().positive().max(2147483647)
export const paging = z.object({
	page: z.coerce.number().int().min(1).max(100000).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
})

export const endpoint = (run, status = 200) => async (req, res, next) => {
	try {
		const result = await run(req)
		if (!result) return res.status(404).json({ success: false, message: 'Resource not found' })
		res.status(status).json({ success: true, ...result })
	} catch (error) {
		if (error instanceof z.ZodError) return res.status(400).json({ success: false, errors: error.issues })
		if (['P2025', 'P2003'].includes(error.code)) return res.status(404).json({ success: false, message: 'Resource not found' })
		if (['P2002', 'P2034'].includes(error.code)) return res.status(409).json({ success: false, message: 'Duplicate or conflicting change' })
		next(error)
	}
}
