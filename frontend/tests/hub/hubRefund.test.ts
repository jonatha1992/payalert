import { beforeAll } from 'vitest'
import { tenantDatabase, uuid } from '../database'
let fixture: Awaited<ReturnType<typeof tenantDatabase>>
beforeAll(async () => { fixture = await tenantDatabase() }, 30000)
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubCharge } from '@/lib/server/hubCharges';
import type { ClientApp } from '@/lib/server/clientApps';
const mocks = vi.hoisted(() => ({ transition: vi.fn(), runTransaction: vi.fn(), fetch: vi.fn(), firestoreUpdates: [] as unknown[], credentialQuery: [] as unknown[] }));
vi.mock('@/lib/payments/secretBox', () => ({ decryptSecret: () => JSON.stringify({ access_token: 'token' }) }));
vi.mock('@/lib/server/hubCharges', () => ({ transitionCharge: mocks.transition }));
import { completeRefund } from '@/lib/server/hubRefund';
const row = { id: 'charge-1', client_app_id: 'app-1', booking_id: 'booking-1', external_reference: '', amount: 1200, currency: 'ARS', preference_id: null, init_point: null, payment_id: 'payment-1', status: 'refunding', expires_at: '', idempotency_key: '', firestore_synced: false, last_error: null, client_apps: { id: uuid(5), business_id: uuid(1), connection_id: uuid(4) } } as HubCharge & { client_apps: ClientApp };
describe('hub refund reconciliation', () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.credentialQuery = []; mocks.firestoreUpdates = []; mocks.transition.mockResolvedValue({ id: 'charge-1' }); mocks.runTransaction.mockImplementation(async (callback: (transaction: { get: (ref: unknown) => Promise<{ data: () => { status: string } }>; update: (ref: unknown, value: unknown) => void }) => unknown) => callback({ get: async () => ({ data: () => ({ status: 'pendiente' }) }), update: (_ref, value) => mocks.firestoreUpdates.push(value) })); vi.stubGlobal('fetch', mocks.fetch); });
  it('CAS-completes approved refunds without writing Firestore using the stable provider key', async () => { mocks.fetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({ status: 'approved' }) }); expect(await completeRefund(row, fixture.store)).toBe('approved'); expect(mocks.fetch.mock.calls[0][1].headers['X-Idempotency-Key']).toBe('refund:' + uuid(5) + ':booking-1'); expect(mocks.firestoreUpdates).toEqual([]); expect(mocks.transition).toHaveBeenCalledWith('charge-1', 'refunding', 'refunded', { last_error: null }); });
  it('restores approved on definitive 4xx', async () => { mocks.fetch.mockResolvedValue({ ok: false, status: 422, json: async () => ({ message: 'invalid' }) }); expect(await completeRefund(row, fixture.store)).toBe('rejected'); expect(mocks.transition).toHaveBeenCalledWith('charge-1', 'refunding', 'approved', { last_error: 'refund_rejected' }); expect(mocks.firestoreUpdates).toEqual([]); });
  it('leaves ambiguous results refunding', async () => { mocks.fetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({ status: 'pending' }) }); expect(await completeRefund(row, fixture.store)).toBe('uncertain'); expect(mocks.transition).not.toHaveBeenCalled(); expect(mocks.firestoreUpdates).toEqual([]); });
});