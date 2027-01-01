import * as schema from '@/db/schema'
﻿import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { afterAll } from 'vitest'
import { DataStore } from '@/lib/server/dataStore'

const clients = new Set<PGlite>()
afterAll(async () => {
  for (const client of clients) await client.close()
})

export function uuid(n: number) {
  return '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
}

export async function testDatabase() {
  const client = new PGlite()
  clients.add(client)
  const queries: { text: string; params: unknown[] }[] = []
  const db = drizzle(client, { logger: { logQuery(text, params) { queries.push({ text, params }) } } })
  await migrate(db, { migrationsFolder: 'db/migrations' })
  queries.length = 0
  // Both drivers implement the same PgDatabase operations, but expose different native clients.
  return { client, db, queries, store: new DataStore(db as unknown as NodePgDatabase) }
}

export async function tenantDatabase() {
  const fixture = await testDatabase()
  const { db } = fixture
  await db.insert(schema.businesses).values([1, 2].map(n => ({ id: uuid(n), name: 'Business ' + n })))
  await db.insert(schema.users).values({ id: uuid(3), business_id: uuid(1), role: 'owner', email: 'admin@example.test' })
  await db.insert(schema.payment_connections).values({
    id: uuid(4), business_id: uuid(1), provider: 'mercado_pago', provider_account_id: '12345',
    credentials_encrypted: 'enc:v1:secret-credentials', webhook_secret_encrypted: 'enc:v1:secret-webhook',
  })
  await db.insert(schema.client_apps).values([
    { id: uuid(5), business_id: uuid(1), connection_id: uuid(4), slug: 'huellitas',
      allowed_origins: ['https://app.example'], connect_return_url: 'https://app.example/return',
      api_key_hash: 'a'.repeat(64), firebase_sa_encrypted: 'enc:v1:secret-service-account' },
    { id: uuid(6), business_id: uuid(2), slug: 'other-app', api_key_hash: 'b'.repeat(64) },
  ])
  fixture.queries.length = 0
  return fixture
}

export function charge(n: number, status = 'pending') {
  return { id: uuid(n), client_app_id: uuid(5), status, amount: 4500, booking_id: 'secret-booking' + n,
    external_reference: 'secret-ref' + n, idempotency_key: 'key' + n, payment_id: 'secret-payment' + n,
    last_error: 'secret-error', payer_ref: 'secret-payer', expires_at: '2030-01-01T00:00:00.000Z' }
}
