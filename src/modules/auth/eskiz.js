const authUrl = 'https://notify.eskiz.uz/api/auth/login'
const sendUrl = 'https://notify.eskiz.uz/api/message/sms/send'

export class SmsError extends Error {}

async function post(url, data, token) {
	return fetch(url, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			...(token && { Authorization: 'Bearer ' + token }),
		},
		body: JSON.stringify(data),
		redirect: 'error',
		signal: AbortSignal.timeout(8000),
	})
}

class SmsService {
	async getToken() {
		const env = process.env
		const response = await post(env.ESKIZ_AUTH_URL || authUrl, {
			email: env.ESKIZ_EMAIL,
			password: env.ESKIZ_PASSWORD,
		})
		if (!response.ok) throw new SmsError(`Eskiz login failed (HTTP ${response.status})`)
		const token = (await response.json()).data?.token
		if (!token) throw new SmsError('Missing Eskiz token')
		return token
	}

	async send(phone, message) {
		const env = process.env
		const configured = env.ESKIZ_EMAIL && env.ESKIZ_PASSWORD && env.ESKIZ_FROM
		const testMode = env.ESKIZ_TEST_MODE === 'true'
		if (testMode && env.NODE_ENV !== 'development') {
			throw new SmsError('Eskiz test mode requires development')
		}
		if (env.NODE_ENV === 'development' && ((!configured && !testMode) || env.SMS_MOCK === 'true')) {
			console.log(`[SMS DEV] To: ${phone} | ${message}`)
			return true
		}
		if (!configured) throw new SmsError('Missing Eskiz configuration')

		const token = await this.getToken()
		const response = await post(env.ESKIZ_SEND_URL || sendUrl, {
			mobile_phone: phone.replace(/^\+/, ''),
			message: testMode ? 'This is test from Eskiz' : message,
			from: env.ESKIZ_FROM,
		}, token)
		if (!response.ok) throw new SmsError(`Eskiz send failed (HTTP ${response.status})`)
		if ((await response.json()).status !== 'waiting') throw new SmsError('Eskiz did not queue SMS')
		if (testMode) console.log(`[ESKIZ TEST] To: ${phone} | ${message}`)
		return true
	}
}

export default new SmsService()
