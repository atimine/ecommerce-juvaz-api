let token

async function post(path, fields, bearer) {
	const body = new FormData()
	for (const [name, value] of Object.entries(fields)) body.set(name, value)
	return fetch('https://notify.eskiz.uz/api/' + path, {
		method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(8000),
		headers: bearer ? { Authorization: 'Bearer ' + bearer } : {},
	})
}

export async function sendSms(phone, code) {
	const { ESKIZ_EMAIL, ESKIZ_PASSWORD, ESKIZ_FROM, ESKIZ_TEMPLATE } = process.env
	if (!ESKIZ_EMAIL || !ESKIZ_PASSWORD || !ESKIZ_FROM || !ESKIZ_TEMPLATE?.includes('{code}')) {
		throw new Error('Missing Eskiz configuration')
	}
	for (let attempt = 0; attempt < 2; attempt++) {
		if (!token) {
			const login = await post('auth/login', { email: ESKIZ_EMAIL, password: ESKIZ_PASSWORD })
			if (!login.ok) throw new Error('Eskiz authentication failed')
			token = (await login.json()).data?.token
			if (!token) throw new Error('Missing Eskiz token')
		}
		const response = await post('message/sms/send', {
			mobile_phone: phone.slice(1),
			message: ESKIZ_TEMPLATE.replace('{code}', code),
			from: ESKIZ_FROM,
		}, token)
		if (response.status === 401) {
			token = undefined
			continue
		}
		if (!response.ok || (await response.json()).status !== 'waiting') {
			throw new Error('SMS not queued')
		}
		return
	}
	throw new Error('Eskiz authentication failed')
}
