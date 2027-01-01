import { describe, expect, it } from 'vitest';
import { testDatabase, uuid } from '../database';
import { businesses, expected_payments } from '@/db/schema';
import { PostgresPaymentsRepository } from '@/lib/server/paymentsRepository';

describe('suggested match persistence', () => {
  it('stores ranked evidence and leaves the expected payment open for manual resolution', async () => {
    const { store, db } = await testDatabase();
    await db.insert(businesses).values({ id: uuid(1), name: 'A' })
    await db.insert(expected_payments).values({ id: uuid(2), business_id: uuid(1), amount: 1250, expires_at: '2026-02-01T10:15:00Z' })
    const repository = new PostgresPaymentsRepository(store);
    await repository.persistExpectedPaymentMatch({ id: 'tx1', businessId: uuid(1), storeId: null }, {
      status: 'MANUAL_REVIEW', candidates: [{ id: uuid(2), evidence: {
        decision: 'SUGGESTED', score: 80, amount: 1250, currency: 'ARS', reference: 'pedido A',
        createdAt: '2026-02-01T10:00:00.000Z', expiresAt: '2026-02-01T10:15:00.000Z', provider: 'uala',
      } }],
    });
    expect((await db.select().from(expected_payments))[0]).toMatchObject({
      business_id: uuid(1), store_id: null, status: 'MANUAL_REVIEW', matched_transaction_id: null,
      match_candidates: [{ transaction_id: 'tx1', score: 80, decision: 'SUGGESTED', amount: 1250,
        currency: 'ARS', reference: 'pedido A', created_at: '2026-02-01T10:00:00.000Z',
        expires_at: '2026-02-01T10:15:00.000Z', provider: 'uala' }],
    });
  }, 30000);
});
