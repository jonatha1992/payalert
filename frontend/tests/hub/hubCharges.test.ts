import { describe, expect, it, vi } from 'vitest'
import { tenantDatabase, charge, uuid } from '../database'
import { hub_charges } from '@/db/schema'
const client = vi.hoisted(() => vi.fn())
vi.mock('@/lib/server/session', () => ({ getServiceClient: client }))
import { transitionCharge, hubChargeTransitions } from '@/lib/server/hubCharges';
describe('hub charge transitions', () => {
  it('defines the full transition table and blocks forbidden terminal reopens', () => {
    expect(hubChargeTransitions).toEqual({ creating: ['pending'], pending: ['approved','rejected','expired','needs_refund'], approved: ['refunding'], refunding: ['approved','refunded'], rejected: ['approved','needs_refund'], expired: ['needs_refund'], needs_refund: [], refunded: [] });
    expect(hubChargeTransitions.expired).not.toContain('approved');
    expect(hubChargeTransitions.rejected).toEqual(['approved', 'needs_refund']);
    expect(hubChargeTransitions.needs_refund).toEqual([]);
    expect(hubChargeTransitions.refunded).toEqual([]);
  });
  it('allows only explicit transitions and filters update by the expected current state', async () => {
    const { db, store } = await tenantDatabase()
    client.mockReturnValue(store)
    await db.insert(hub_charges).values([charge(1), charge(2, 'rejected'), charge(3, 'rejected')])
    await transitionCharge(uuid(1), 'pending', 'approved', { payment_id: 'mp1' })
    expect(await transitionCharge(uuid(1), 'pending', 'rejected')).toBeNull()
    await transitionCharge(uuid(2), 'rejected', 'approved', { payment_id: 'mp2' })
    await transitionCharge(uuid(3), 'rejected', 'needs_refund', { payment_id: 'mp3' })
    expect(await db.select().from(hub_charges).orderBy(hub_charges.id)).toMatchObject([
      { status: 'approved', payment_id: 'mp1' }, { status: 'approved', payment_id: 'mp2' },
      { status: 'needs_refund', payment_id: 'mp3' },
    ])
    await expect(transitionCharge(uuid(1), 'expired', 'approved')).rejects.toThrow('Invalid hub charge transition');
    await expect(transitionCharge(uuid(1), 'approved', 'rejected')).rejects.toThrow('Invalid hub charge transition');
    await expect(transitionCharge(uuid(1), 'needs_refund', 'approved')).rejects.toThrow('Invalid hub charge transition');
    await expect(transitionCharge(uuid(1), 'refunded', 'approved')).rejects.toThrow('Invalid hub charge transition');
  });
});
