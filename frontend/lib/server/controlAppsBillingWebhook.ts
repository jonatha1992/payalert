import 'server-only';
import { createHmac } from 'node:crypto';
import type { ClientApp } from '@/lib/server/clientApps';
import type { HubCharge } from '@/lib/server/hubCharges';
import { logStructured } from '@/lib/server/structuredLog';

type BillingCharge = Pick<HubCharge, 'booking_id' | 'payer_ref' | 'amount' | 'id' | 'payment_id'> & {
  client_apps: Pick<ClientApp, 'slug'>;
};
type BillingEvent = 'payment.approved' | 'payment.refunded';
type BillingDeps = { env?: Record<string, string | undefined>; fetchImpl?: typeof fetch; timeoutMs?: number };
const targetCode = /^[a-zA-Z0-9_-]{1,64}$/;

export function parseSubscriptionTarget(charge: BillingCharge) {
  if (!charge.booking_id.startsWith('sub:')) return null;
  const segments = charge.booking_id.split(':');
  if (segments.length !== 3 && segments.length !== 4) return null;

  const clientSlug = charge.client_apps?.slug?.trim();
  if (!clientSlug || !targetCode.test(clientSlug)) return null;
  if (segments.length === 4 && segments[1] !== clientSlug) return null;

  const plan_code = segments[segments.length - 2];
  const nonce = segments[segments.length - 1];
  const payerRef = charge.payer_ref?.trim();
  if (!targetCode.test(plan_code) || !nonce || !payerRef) return null;

  const user = payerRef.includes('@') ? { user_email: payerRef.toLowerCase() } : { user_id: payerRef };
  return { app_slug: clientSlug, ...user, plan_code };
}

export function signControlAppsPayload(rawBody: string, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')}`;
}

export async function notifyControlAppsBilling(type: BillingEvent, charge: BillingCharge, deps: BillingDeps = {}) {
  try {
    const env = deps.env ?? process.env;
    const url = env.CONTROL_APPS_BILLING_WEBHOOK_URL?.trim();
    const secret = env.CONTROL_APPS_WEBHOOK_SECRET?.trim();
    if (!url || !secret) return { sent: false, reason: 'not_configured' } as const;

    const target = parseSubscriptionTarget(charge);
    if (!target) return { sent: false, reason: 'not_subscription' } as const;

    const rawBody = JSON.stringify({
      type,
      event_id: `payalert:${charge.payment_id || charge.id}:${type}`,
      ...target,
      amount_ars: Math.round(charge.amount),
    });
    const response = await (deps.fetchImpl ?? fetch)(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-payalert-signature': signControlAppsPayload(rawBody, secret) },
      body: rawBody,
      signal: AbortSignal.timeout(deps.timeoutMs ?? 8000),
    });
    if (response.ok) return { sent: true, status: response.status } as const;

    logStructured('control_apps_billing_webhook_failed', { type, chargeId: charge.id, status: response.status });
    return { sent: false, reason: 'http_error' } as const;
  } catch (error) {
    const reason = error instanceof DOMException && error.name === 'TimeoutError' ? 'timeout' : 'request_error';
    logStructured('control_apps_billing_webhook_failed', { type, chargeId: charge.id, reason });
    return { sent: false, reason } as const;
  }
}