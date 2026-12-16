export const errorHandler = (err, req, res, next) => {
	if (res.headersSent) {
		return next(err)
	}

	if (err.type === 'entity.parse.failed') {
		return res.status(400).json({
			success: false,
			message: 'Invalid JSON request body',
		})
	}

	console.error(err)

	return res.status(500).json({
		success: false,
		message: 'Internal server error',
	})
}
