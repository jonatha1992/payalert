import { describe, expect, it, vi } from 'vitest';
import { SupabasePaymentsRepository } from '@/lib/server/paymentsRepository';

describe('suggested match persistence', () => {
  it('stores ranked evidence and leaves the expected payment open for manual resolution', async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const repository = new SupabasePaymentsRepository({ rpc } as never);
    await repository.persistExpectedPaymentMatch({ id: 'tx1', businessId: 'biz1', storeId: null }, {
      status: 'MANUAL_REVIEW', candidates: [{ id: 'ep1', evidence: {
        decision: 'SUGGESTED', score: 80, amount: 1250, currency: 'ARS', reference: 'pedido A',
        createdAt: '2026-02-01T10:00:00.000Z', expiresAt: '2026-02-01T10:15:00.000Z', provider: 'uala',
      } }],
    });
    expect(rpc).toHaveBeenCalledExactlyOnceWith('review_expected_payment_matches', {
      p_business_id: 'biz1', p_store_id: null, p_transaction_id: 'tx1',
      p_candidates: [{ id: 'ep1', evidence: { score: 80, decision: 'SUGGESTED', amount: 1250,
        currency: 'ARS', reference: 'pedido A', created_at: '2026-02-01T10:00:00.000Z',
        expires_at: '2026-02-01T10:15:00.000Z', provider: 'uala' } }],
    });
  });
});
