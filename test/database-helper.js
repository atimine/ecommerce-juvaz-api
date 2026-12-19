import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import pg from 'pg'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import 'dotenv/config'

export async function testDatabase(t) {
	const connectionString = process.env.OTP_TEST_DATABASE_URL
	const schema = 'otp_test_' + randomBytes(10).toString('hex')
	const db = new pg.Client({ connectionString })
	await db.connect()
	await db.query('CREATE SCHEMA ' + schema)
	const adapter = new PrismaPg({ connectionString, options: '-c search_path=' + schema }, { schema })
	const prisma = new PrismaClient({ adapter })
	t.after(async () => {
		await prisma.$disconnect()
		await db.query('DROP SCHEMA ' + schema + ' CASCADE')
		await db.end()
	})
	await db.query('SET search_path TO ' + schema)
	for (const folder of (await readdir('prisma/migrations')).sort()) {
		if (/^\d+_/.test(folder)) await db.query(await readFile('prisma/migrations/' + folder + '/migration.sql', 'utf8'))
	}
	assert.equal((await prisma.$queryRaw`SELECT current_schema() AS name`)[0].name, schema)
	globalThis.isolatedClient = prisma
	const hooks = registerHooks({
		load(url, context, next) {
			if (url.endsWith('/src/config/db.js')) {
				return { format: 'module', shortCircuit: true, source: 'export default globalThis.isolatedClient' }
			}
			return next(url, context)
		},
	})
	try {
		assert.equal((await import('../src/config/db.js')).default, prisma)
	} finally {
		hooks.deregister()
		delete globalThis.isolatedClient
	}
	return prisma
}
