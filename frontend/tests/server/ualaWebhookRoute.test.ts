import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

// Fake Supabase: an attacker-reachable DB with one active Ualá token and no expected order.
const db = vi.hoisted(() => {
  const writes: Array<{ table: string; op: string }> = [];
  const rows: Record<string, unknown> = { payment_tokens: { business_id: 'victim-business' } };
  function builder(table: string) {
    const result = () => Promise.resolve({ data: rows[table] ?? null, error: null });
    const chain: Record<string, unknown> = {};
    for (const method of ['select', 'eq', 'in', 'limit', 'order', 'is', 'gte', 'lte']) chain[method] = () => chain;
    for (const op of ['insert', 'upsert', 'update', 'delete']) {
      chain[op] = () => { writes.push({ table, op }); return chain; };
    }
    chain.single = result;
    chain.maybeSingle = result;
    chain.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => result().then(resolve, reject);
    return chain;
  }
  const client = {
    from: (table: string) => builder(table),
    rpc: () => Promise.resolve({ data: null, error: new Error('rpc unavailable in test') }),
  };
  return { writes, client };
});

vi.mock('server-only', () => ({}));
vi.mock('@supabase/supabase-js', () => ({ createClient: vi.fn(() => db.client) }));

function unsignedPayment(): NextRequest {
  const body = JSON.stringify({ id: 'forged-1', event: 'payment.created', amount: 99999, status: 'PAID' });
  return {
    headers: new Headers({ 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9' }),
    nextUrl: new URL('https://payalert.test/api/webhooks/uala'),
    text: async () => body,
  } as unknown as NextRequest;
}

beforeEach(() => {
  db.writes.length = 0;
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://supabase.test');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-role-test');
  vi.stubEnv('UALA_WEBHOOK_SECRET', '');
});

describe('Ualá webhook route', () => {
  it('does not record a payment from an unsigned body that matches no order PayAlert created', async () => {
    const { POST } = await import('@/app/api/webhooks/uala/route');
    const response = await POST(unsignedPayment(), undefined);

    expect(db.writes.filter((write) => write.table === 'transactions')).toEqual([]);
    expect(db.writes.filter((write) => write.table === 'webhook_events')).toEqual([]);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true });
  });
});
