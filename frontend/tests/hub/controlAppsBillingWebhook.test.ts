import { beforeAll } from 'vitest'
import { tenantDatabase, uuid } from '../database'
let fixture: Awaited<ReturnType<typeof tenantDatabase>>
beforeAll(async () => { fixture = await tenantDatabase() }, 30000)
import { hub_charges, client_apps } from '@/db/schema'
import { eq } from 'drizzle-orm'
import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { notifyControlAppsBilling, parseSubscriptionTarget, signControlAppsPayload } from '@/lib/server/controlAppsBillingWebhook';
import { completeRefund } from '@/lib/server/hubRefund';
import { applyHubPayment } from '@/lib/server/hubWebhook';

const { transitionCharge, logStructured } = vi.hoisted(() => ({ transitionCharge: vi.fn(), logStructured: vi.fn() }));
vi.mock('@/lib/server/hubCharges', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/server/hubCharges')>(), transitionCharge,
}));
vi.mock('@/lib/server/session', () => ({ getServiceClient: vi.fn() }));
vi.mock('@/lib/server/structuredLog', () => ({ logStructured }));
vi.mock('@/lib/payments/secretBox', () => ({ decryptSecret: () => '{"access_token":"token"}' }));

const url = 'https://control-apps.test/api/billing/webhooks/payalert';
const secret = 'billing-test-secret';
const env = { CONTROL_APPS_BILLING_WEBHOOK_URL: ` ${url} `, CONTROL_APPS_WEBHOOK_SECRET: ` ${secret} ` };
const charge = {
  id: 'charge-1', payment_id: 'mp-1', booking_id: 'sub:Pro_1:nonce', payer_ref: ' User-Á ', amount: 1200.6,
  currency: 'ARS', status: 'pending' as const, expires_at: '2030-01-01T00:00:00Z',
  client_apps: { id: 'hub-1', slug: 'hub-app', connection_id: 'conn-1', business_id: 'biz-1' },
};

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Control Apps billing webhook', () => {
  it('uses the client slug for a three-segment booking and trims the user ID', () => {
    expect(parseSubscriptionTarget(charge)).toEqual({ app_slug: 'hub-app', plan_code: 'Pro_1', user_id: 'User-Á' });
  });

  it('accepts a four-segment booking matching the trimmed client slug and normalizes the user email', () => {
    expect(parseSubscriptionTarget({
      ...charge, booking_id: 'sub:hub-app:plan:n', payer_ref: ' Person@EXAMPLE.COM ', client_apps: { slug: ' hub-app ' },
    })).toEqual({ app_slug: 'hub-app', plan_code: 'plan', user_email: 'person@example.com' });
  });

  it('rejects a booking targeting another app without sending the webhook', async () => {
    const foreignTarget = { ...charge, booking_id: 'sub:other-app:plan:n' };
    const fetchImpl = vi.fn<typeof fetch>();

    expect(parseSubscriptionTarget(foreignTarget)).toBeNull();
    await expect(notifyControlAppsBilling('payment.approved', foreignTarget, { env, fetchImpl }))
      .resolves.toEqual({ sent: false, reason: 'not_subscription' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    { booking_id: 'turno-huellitas-123' }, { booking_id: 'sub:pro' }, { booking_id: 'sub:a:pro:n:extra' },
    { booking_id: 'sub:pro:' }, { booking_id: 'sub:bad.slug:pro:n' }, { booking_id: 'sub:bad plan:n' },
    { booking_id: `sub:${'p'.repeat(65)}:n` }, { client_apps: { slug: '' } }, { payer_ref: ' ' }, { payer_ref: null },
    { booking_id: 'sub:hub-app:plan:n', client_apps: { slug: ' ' } }, { client_apps: { slug: 'bad.slug' } },
  ])('ignores an invalid subscription target (%j)', (override) => {
    expect(parseSubscriptionTarget({ ...charge, ...override })).toBeNull();
  });

  it('POSTs the exact payload and signs the UTF-8 raw body', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    await expect(notifyControlAppsBilling('payment.approved', charge, { env, fetchImpl })).resolves.toEqual({ sent: true, status: 204 });

    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(url, expect.objectContaining({ method: 'POST', signal: expect.any(AbortSignal) }));
    const request = fetchImpl.mock.calls[0][1];
    const rawBody = String(request?.body);
    expect(JSON.parse(rawBody)).toEqual({
      type: 'payment.approved', event_id: 'payalert:mp-1:payment.approved', app_slug: 'hub-app',
      user_id: 'User-Á', plan_code: 'Pro_1', amount_ars: 1201,
    });
    const signature = `sha256=${createHmac('sha256', secret).update(Buffer.from(rawBody)).digest('hex')}`;
    expect(request?.headers).toEqual({ 'Content-Type': 'application/json', 'x-payalert-signature': signature });
    expect(signControlAppsPayload(rawBody + '\n', secret)).not.toBe(signature);
  });

  it('falls back to the charge ID for a refund without a payment ID', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 200 }));
    await notifyControlAppsBilling('payment.refunded', { ...charge, payment_id: null }, { env, fetchImpl });
    expect(JSON.parse(String(fetchImpl.mock.calls[0][1]?.body))).toMatchObject({
      type: 'payment.refunded', event_id: 'payalert:charge-1:payment.refunded',
    });
  });

  it.each([{}, { CONTROL_APPS_WEBHOOK_SECRET: secret }, { ...env, CONTROL_APPS_WEBHOOK_SECRET: ' ' }])(
    'skips missing configuration (%j)', async (missingEnv) => {
      const fetchImpl = vi.fn<typeof fetch>();
      await expect(notifyControlAppsBilling('payment.approved', charge, { env: missingEnv, fetchImpl }))
        .resolves.toEqual({ sent: false, reason: 'not_configured' });
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );

  it('never sends a normal Huellitas booking even with the webhook enabled', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    await expect(notifyControlAppsBilling('payment.approved', { ...charge, booking_id: 'turno-123' }, { env, fetchImpl }))
      .resolves.toEqual({ sent: false, reason: 'not_subscription' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('logs HTTP 500 and resolves without throwing', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 500 }));
    await expect(notifyControlAppsBilling('payment.approved', charge, { env, fetchImpl }))
      .resolves.toEqual({ sent: false, reason: 'http_error' });
    expect(logStructured).toHaveBeenCalledExactlyOnceWith('control_apps_billing_webhook_failed', {
      type: 'payment.approved', chargeId: charge.id, status: 500,
    });
  });

  it.each([
    [new TypeError('network failure'), 'request_error'],
    [new DOMException('deadline expired', 'TimeoutError'), 'timeout'],
  ])('logs %s without exposing raw errors or throwing', async (error, reason) => {
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(error);
    await expect(notifyControlAppsBilling('payment.refunded', charge, { env, fetchImpl, timeoutMs: 10 }))
      .resolves.toEqual({ sent: false, reason });
    expect(logStructured).toHaveBeenCalledExactlyOnceWith('control_apps_billing_webhook_failed', {
      type: 'payment.refunded', chargeId: charge.id, reason,
    });
  });
});

function configureWebhook() {
  vi.stubEnv('CONTROL_APPS_BILLING_WEBHOOK_URL', url);
  vi.stubEnv('CONTROL_APPS_WEBHOOK_SECRET', secret);
  const fetchImpl = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchImpl);
  return fetchImpl;
}

describe('Hub billing dispatch', () => {
  const payment = { externalReference: 'hub-ref', externalId: 'mp-new', amount: Math.round(charge.amount), currency: 'ARS', occurredAt: '2026-12-26T00:00:00Z' };

  async function paymentDb(row: { expires_at: string }) {
    await fixture.db.delete(hub_charges)
    await fixture.db.update(client_apps).set({ slug: 'hub-app' }).where(eq(client_apps.id, uuid(5)))
    await fixture.db.insert(hub_charges).values({ id: uuid(7), client_app_id: uuid(5), amount: payment.amount,
      booking_id: charge.booking_id, payer_ref: charge.payer_ref, expires_at: row.expires_at,
      external_reference: payment.externalReference, idempotency_key: 'billing' })
    return fixture.store
  }

  it.each([
    ['CONFIRMED', charge.expires_at, 'approved', true],
    ['REJECTED', charge.expires_at, 'rejected', false],
    ['CONFIRMED', '2020-01-01T00:00:00Z', 'needs_refund', false],
  ] as const)('dispatches approval only after persisting %s as %s (%s)', async (status, expires_at, next, sends) => {
    const fetchImpl = configureWebhook().mockResolvedValue(new Response(null, { status: 204 }));
    transitionCharge.mockResolvedValue({ id: charge.id });

    await applyHubPayment({ ...payment, status }, await paymentDb({ ...charge, expires_at }));
    expect(transitionCharge).toHaveBeenCalledExactlyOnceWith(uuid(7), 'pending', next, { payment_id: payment.externalId, last_error: null });
    if (!sends) {
      expect(fetchImpl).not.toHaveBeenCalled();
      return;
    }
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(url, expect.objectContaining({ method: 'POST' }));
    expect(fetchImpl).toHaveBeenCalledAfter(transitionCharge);
    expect(JSON.parse(String(fetchImpl.mock.calls[0][1]?.body))).toMatchObject({
      type: 'payment.approved', event_id: 'payalert:mp-new:payment.approved',
    });
  });

  it('does not dispatch an approval after losing the CAS transition', async () => {
    const fetchImpl = configureWebhook();
    const row = { ...charge, status: 'pending' };
    transitionCharge.mockImplementation(async () => { await fixture.db.update(hub_charges).set({ status: 'approved' }); return null; });

    await applyHubPayment({ ...payment, status: 'CONFIRMED' }, await paymentDb(row));
    expect(transitionCharge).toHaveBeenCalledTimes(1);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  const refundRow = { ...charge, client_apps: { ...charge.client_apps, connection_id: uuid(4), business_id: uuid(1) }, status: 'refunding' } as Parameters<typeof completeRefund>[0];

  it.each([
    [200, 'approved', 'approved', true], [422, 'rejected', 'rejected', false], [200, 'pending', 'uncertain', false],
  ] as const)('dispatches a refund only after completion (provider HTTP %i, %s)', async (http, status, result, sends) => {
    const fetchImpl = configureWebhook().mockResolvedValueOnce(new Response(JSON.stringify({ status }), { status: http }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    transitionCharge.mockResolvedValue({ id: charge.id });

    await expect(completeRefund(refundRow, fixture.store)).resolves.toBe(result);
    expect(fetchImpl).toHaveBeenCalledTimes(sends ? 2 : 1);
    if (!sends) return;
    expect(transitionCharge).toHaveBeenCalledExactlyOnceWith(charge.id, 'refunding', 'refunded', { last_error: null });
    expect(fetchImpl).toHaveBeenNthCalledWith(2, url, expect.objectContaining({ method: 'POST' }));
    expect(fetchImpl.mock.invocationCallOrder[1]).toBeGreaterThan(transitionCharge.mock.invocationCallOrder[0]);
    expect(JSON.parse(String(fetchImpl.mock.calls[1][1]?.body))).toMatchObject({
      type: 'payment.refunded', event_id: 'payalert:mp-1:payment.refunded',
    });
  });

  it('does not dispatch a refund if the completed transition lost the CAS', async () => {
    const fetchImpl = configureWebhook().mockResolvedValueOnce(new Response('{"status":"approved"}'));
    transitionCharge.mockResolvedValue(null);

    await expect(completeRefund(refundRow, fixture.store)).rejects.toThrow('refund_charge_transition_lost');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});