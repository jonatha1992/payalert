import { beforeEach, describe, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/server/session', () => ({ getServiceClient: () => ({ from: () => ({ update: (patch: unknown) => ({ eq: (_key: string, value: string) => ({ eq: (_key2: string, from: string) => ({ select: () => ({ maybeSingle: async () => mock.query(patch, value, from) }) }) }) }) }) }) }));
import { transitionCharge, hubChargeTransitions } from '@/lib/server/hubCharges';
describe('hub charge transitions', () => {
  it('defines the full transition table and blocks forbidden terminal reopens', () => {
    expect(hubChargeTransitions).toEqual({ creating: ['pending'], pending: ['approved','rejected','expired','needs_refund'], approved: ['refunding'], refunding: ['approved','refunded'], rejected: ['approved','needs_refund'], expired: ['needs_refund'], needs_refund: [], refunded: [] });
    expect(hubChargeTransitions.expired).not.toContain('approved');
    expect(hubChargeTransitions.rejected).toEqual(['approved', 'needs_refund']);
    expect(hubChargeTransitions.needs_refund).toEqual([]);
    expect(hubChargeTransitions.refunded).toEqual([]);
  });
  beforeEach(() => { vi.clearAllMocks(); mock.query.mockResolvedValue({ data: { id: 'c1', status: 'approved' }, error: null }); });
  it('allows only explicit transitions and filters update by the expected current state', async () => {
    await transitionCharge('c1', 'pending', 'approved', { payment_id: 'mp1' });
    expect(mock.query).toHaveBeenCalledWith(expect.objectContaining({ status: 'approved', payment_id: 'mp1' }), 'c1', 'pending');
    await transitionCharge('c1', 'rejected', 'approved', { payment_id: 'mp2' });
    expect(mock.query).toHaveBeenCalledWith(expect.objectContaining({ status: 'approved', payment_id: 'mp2' }), 'c1', 'rejected');
    await transitionCharge('c1', 'rejected', 'needs_refund', { payment_id: 'mp3' });
    expect(mock.query).toHaveBeenCalledWith(expect.objectContaining({ status: 'needs_refund', payment_id: 'mp3' }), 'c1', 'rejected');
    await expect(transitionCharge('c1', 'expired', 'approved')).rejects.toThrow('Invalid hub charge transition');
    await expect(transitionCharge('c1', 'approved', 'rejected')).rejects.toThrow('Invalid hub charge transition');
    await expect(transitionCharge('c1', 'needs_refund', 'approved')).rejects.toThrow('Invalid hub charge transition');
    await expect(transitionCharge('c1', 'refunded', 'approved')).rejects.toThrow('Invalid hub charge transition');
  });
});
