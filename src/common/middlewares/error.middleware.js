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

	if (err.name === 'MulterError') {
		return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
			success: false,
			message:
				err.code === 'LIMIT_FILE_SIZE'
					? 'Maximum image size is 5 MB'
					: err.message,
		})
	}

	console.error(err)

	return res.status(500).json({
		success: false,
		message: 'Internal server error',
	})
}
