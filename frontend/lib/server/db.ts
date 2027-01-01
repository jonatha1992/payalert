import { DataStore } from './dataStore'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'

function connect() {
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) throw new Error('Falta DATABASE_URL para la base de PayAlert')
  const pool = new Pool({
    connectionString, max: 10, connectionTimeoutMillis: 5000,
    statement_timeout: 15000, query_timeout: 16000, options: '-c timezone=UTC',
  })
  pool.on('error', (error) => console.error('[PayAlert] PostgreSQL pool', error.name))
  return drizzle(pool)
}

const runtime = globalThis as typeof globalThis & { payalertDb?: ReturnType<typeof connect> }
export function getDb() {
  return runtime.payalertDb ??= connect()
}

export function getServiceClient() { return new DataStore(getDb()) }
