import { beforeAll } from 'vitest'
import { tenantDatabase, uuid } from '../database'
let fixture: Awaited<ReturnType<typeof tenantDatabase>>
beforeAll(async () => { fixture = await tenantDatabase() }, 30000)
import { charge } from '../database'
import { hub_charges } from '@/db/schema'
import * as charges from '@/lib/server/hubCharges'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { applyHubPayment } from '@/lib/server/hubWebhook'
vi.mock('@/lib/server/session', () => ({ getServiceClient: () => fixture.store }))
const transition = vi.spyOn(charges, 'transitionCharge')
const saved = async () => (await fixture.db.select().from(hub_charges))[0]
const setStatus = (status: string) => fixture.db.update(hub_charges).set({ status })
const mismatchWrites = () => fixture.queries.filter(q => q.params.includes('payment_amount_or_currency_mismatch'))
beforeEach(async () => {
  transition.mockReset()
  await fixture.db.delete(hub_charges)
  await fixture.db.insert(hub_charges).values({ ...charge(1), external_reference: 'opaque-ref', amount: 1200, last_error: null })
  fixture.queries.length = 0
})
const payment = (changes: Record<string, unknown> = {}) => ({ externalReference: 'opaque-ref', externalId: 'mp-1', amount: 1200, currency: 'ARS', status: 'CONFIRMED' as const, ...changes });


describe('hub Mercado Pago webhook handling', () => {
  it('confirms an unexpired hub charge without Firestore writes', async () => {
    await applyHubPayment(payment(), fixture.store);
    expect(await saved()).toMatchObject({ status: 'approved', payment_id: 'mp-1' });
    expect(transition).toHaveBeenCalledWith(uuid(1), 'pending', 'approved', { payment_id: 'mp-1', last_error: null });
    expect(mismatchWrites()).toHaveLength(0);
  });
  it('records amount or currency mismatches without confirming', async () => {
      await applyHubPayment(payment({ amount: 1201 }), fixture.store);
      expect((await saved()).status).toBe('pending');
      expect((await saved()).last_error).toBe('payment_amount_or_currency_mismatch');
      expect(transition).not.toHaveBeenCalled();
    });
  it('marks a late approval needs_refund and never confirms the booking', async () => {
    await fixture.db.update(hub_charges).set({ expires_at: '2000-01-01T00:00:00.000Z' });
    await applyHubPayment(payment(), fixture.store);
    expect((await saved()).status).toBe('needs_refund');
    expect(mismatchWrites()).toHaveLength(0);
  });
  it('approves a rejected charge when a retry payment is confirmed before expiry', async () => {
    await applyHubPayment(payment({ status: 'REJECTED', externalId: 'mp-rej' }), fixture.store);
    expect((await saved()).status).toBe('rejected');
    transition.mockClear();
    await applyHubPayment(payment({ externalId: 'mp-ok' }), fixture.store);
    expect(await saved()).toMatchObject({ status: 'approved', payment_id: 'mp-ok' });
    expect(transition).toHaveBeenCalledWith(uuid(1), 'rejected', 'approved', { payment_id: 'mp-ok', last_error: null });
  });
  it('marks a rejected charge as needs_refund when retry approval is past expiry', async () => {
    await setStatus('rejected');
    await fixture.db.update(hub_charges).set({ expires_at: '2000-01-01T00:00:00.000Z' });
    await applyHubPayment(payment({ externalId: 'mp-late' }), fixture.store);
    expect(await saved()).toMatchObject({ status: 'needs_refund', payment_id: 'mp-late' });
    expect(transition).toHaveBeenCalledWith(uuid(1), 'rejected', 'needs_refund', { payment_id: 'mp-late', last_error: null });
  });
  it('does not approve a rejected charge when payment amount mismatches', async () => {
    await setStatus('rejected');
    await applyHubPayment(payment({ amount: 1201 }), fixture.store);
    expect((await saved()).status).toBe('rejected');
    expect((await saved()).last_error).toBe('payment_amount_or_currency_mismatch');
    expect(transition).not.toHaveBeenCalled();
  });
  it('ignores a late REJECTED event once the charge is approved', async () => {
    await setStatus('approved');
    await applyHubPayment(payment({ status: 'REJECTED', externalId: 'mp-late-rej' }), fixture.store);
    expect((await saved()).status).toBe('approved');
    expect(transition).not.toHaveBeenCalled();
  });
  it('re-reads and approves when a concurrent pending->rejected race hits CAS', async () => {
    transition
      .mockImplementationOnce(async () => { await setStatus('rejected'); return null; });
    await applyHubPayment(payment({ externalId: 'mp-race' }), fixture.store);
    expect(await saved()).toMatchObject({ status: 'approved', payment_id: 'mp-race' });
    expect(transition).toHaveBeenNthCalledWith(1, uuid(1), 'pending', 'approved', { payment_id: 'mp-race', last_error: null });
    expect(transition).toHaveBeenNthCalledWith(2, uuid(1), 'rejected', 'approved', { payment_id: 'mp-race', last_error: null });
  });
  it('finishes cleanly if re-read sees approved and throws after 3 CAS conflicts', async () => {
    transition.mockImplementationOnce(async () => { await setStatus('approved'); return null; });
    await expect(applyHubPayment(payment(), fixture.store)).resolves.toBeUndefined();
    expect(transition).toHaveBeenCalledTimes(1);

    await setStatus('pending');
    transition.mockReset(); transition.mockResolvedValue(null);
    await expect(applyHubPayment(payment(), fixture.store)).rejects.toThrow('Concurrent hub charge transition conflict');
    expect(transition).toHaveBeenCalledTimes(3);
  });
  it('does not reopen approved, refunded or needs_refund charges', async () => {
    for (const terminal of ['approved', 'refunded', 'needs_refund'] as const) {
      await setStatus(terminal);
      await applyHubPayment(payment(), fixture.store);
      expect((await saved()).status).toBe(terminal);
    }
    expect(transition).not.toHaveBeenCalled();
  });
});
