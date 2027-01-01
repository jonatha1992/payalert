import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import pg from 'pg'

const connectionString = process.env.DATABASE_URL
if (!connectionString) throw new Error('Falta DATABASE_URL para migrar PayAlert')
const pool = new pg.Pool({ connectionString, max: 1, connectionTimeoutMillis: 5000 })
try {
  await migrate(drizzle(pool), { migrationsFolder: 'db/migrations' })
} finally {
  await pool.end()
}
