import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

import { testDatabase, uuid } from '../database';
import { businesses, payment_tokens, transactions, webhook_events } from '@/db/schema';
const getServiceClient = vi.hoisted(() => vi.fn())
vi.mock('@/lib/server/session', () => ({ getServiceClient }));

import { POST } from '@/app/api/webhooks/uala/route';

function unsignedPayment(): NextRequest {
  const body = JSON.stringify({ id: 'forged-1', event: 'payment.created', amount: 99999, status: 'PAID' });
  return {
    headers: new Headers({ 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' }),
    nextUrl: new URL('https://payalert.test/api/webhooks/uala'),
    text: async () => body,
  } as unknown as NextRequest;
}

beforeEach(() => {
  vi.stubEnv('UALA_WEBHOOK_SECRET', '');
});

describe('Ualá webhook route', () => {
  it('does not record a payment from an unsigned body that matches no order PayAlert created', async () => {
    const { db, store } = await testDatabase()
    getServiceClient.mockReturnValue(store)
    await db.insert(businesses).values({ id: uuid(1), name: 'A' })
    await db.insert(payment_tokens).values({ business_id: uuid(1), provider: 'uala', token_value: 'fixture' })
    const response = await POST(unsignedPayment(), undefined);

    expect(await db.select().from(transactions)).toEqual([]);
    expect(await db.select().from(webhook_events)).toEqual([]);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true });
  }, 30000);
});
