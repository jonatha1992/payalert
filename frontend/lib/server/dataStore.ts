import { sql, type SQL } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import type * as schema from '@/db/schema'
import { DataQuery, databaseError } from './dataQuery'
import type { QueueRow } from './webhookQueue'

export class DataStore {
  constructor(readonly db: NodePgDatabase) {}

  table<K extends keyof typeof schema>(name: K) {
    return new DataQuery(this.db, name)
  }

  transaction<T>(work: (store: DataStore) => Promise<T>) {
    return this.db.transaction(tx => work(new DataStore(tx)))
  }

  private async rows<T>(statement: SQL) {
    try {
      const result = await this.db.execute(statement)
      const rows = result.rows.map(row => {
        const values: Record<string, unknown> = { ...row }
        for (const [key, value] of Object.entries(values)) {
          if (value != null && key.endsWith('_at')) values[key] = new Date(String(value)).toISOString()
          if (['approved_amount', 'total', 'approved', 'pending', 'dead'].includes(key)) values[key] = Number(value)
        }
        return values
      })
      return { data: rows as T[], error: null }
    } catch (error) {
      return { data: null, error: databaseError(error) }
    }
  }

  claimEvents(p: { p_limit: number; p_now: string; p_locked_before: string }) {
    return this.rows<QueueRow>(sql`select * from public.claim_webhook_events(
      ${p.p_limit}, ${p.p_now}, ${p.p_locked_before})`)
  }

  queueMetrics(p: { p_now: string }) {
    return this.rows<{ pending: number; dead: number; oldest_pending_age_seconds: number }>(
      sql`select * from public.webhook_queue_metrics(${p.p_now})`)
  }

  reviewMatches(p: { p_business_id: string; p_store_id: string | null | undefined; p_transaction_id: string; p_candidates: unknown }) {
    return this.rows(sql`select public.review_expected_payment_matches(
      ${p.p_business_id}, ${p.p_store_id ?? null}, ${p.p_transaction_id}, ${JSON.stringify(p.p_candidates)}::jsonb)`)
  }

  appMetrics(p: { p_app_ids: string[] }) {
    return this.rows<Record<string, unknown>>(sql`select * from public.admin_client_app_metrics(
      ${sql.param(p.p_app_ids)}::uuid[])`)
  }

  hit(key: string, seconds: number, limit: number) {
    return this.rows<{ allowed: boolean; remaining: number; retry_after: number }>(
      sql`select * from public.rate_limit_hit(${key}, ${seconds}, ${limit})`)
  }
}
