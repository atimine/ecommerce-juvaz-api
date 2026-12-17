import { z } from 'zod'

export const localizedString = z
	.object({
		uz: z.string().trim().min(1),
		en: z.string().trim().min(1),
		ru: z.string().trim().min(1),
	})
	.strict()
