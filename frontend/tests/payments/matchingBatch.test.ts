import { createClient } from '@supabase/supabase-js';
import { expect, it } from 'vitest';
import { matchTransaction } from '@/lib/payments/matching';
import type { NormalizedTransaction } from '@/lib/payments/types';
import { SupabasePaymentsRepository } from '@/lib/server/paymentsRepository';

const businessId = 'biz1';
const storeId = 'store1';
const createdAt = '2026-02-01T10:00:00.000Z';
const expiresAt = '2026-02-01T10:15:00.000Z';
const tx: NormalizedTransaction = {
  provider: 'uala', externalId: 'one', providerAccountId: null, direction: 'IN', amount: 1250,
  currency: 'ARS', status: 'CONFIRMED', occurredAt: createdAt, payerName: null, payerIdentifier: null,
  description: null, externalReference: null, raw: {},
};

function expectedRow(id: string, fields: Record<string, unknown> = {}) {
  return {
    id, business_id: businessId, store_id: storeId, amount: 1250, currency: 'ARS', reference: `pedido ${id}`,
    status: 'WAITING', created_at: createdAt, expires_at: expiresAt, provider: 'uala',
    provider_order_id: null, checkout_url: null, match_candidates: [], ...fields,
  };
}

function setup(rows: ReturnType<typeof expectedRow>[], maxRows = 1000) {
  const calls: { method: string; table: string; query: URLSearchParams; body: unknown }[] = [];
  const db = createClient('https://supabase.invalid', 'test-key', {
    auth: { persistSession: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      const table = url.pathname.replace('/rest/v1/', '');
      const query = url.searchParams;
      const method = init?.method ?? 'GET';
      calls.push({ method, table, query, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
      if (table === 'expected_payments' && method === 'GET') {
        const cursor = query.get('id')?.slice(3) ?? '';
        const scoped = rows.filter(row => row.id > cursor && query.get('business_id') === `eq.${row.business_id}`
          && (!query.has('store_id') || query.get('store_id') === `eq.${row.store_id}`)
          && query.get('status') === `eq.${row.status}`);
        if (query.get('order') === 'id.asc') scoped.sort((a, b) => a.id.localeCompare(b.id));
        return Response.json(scoped.slice(0, Math.min(maxRows, Number(query.get('limit') ?? maxRows))));
      }
      if (table === 'rpc/review_expected_payment_matches' && method === 'POST') return new Response(null, { status: 204 });
      if (table === 'expected_payments' && method === 'PATCH') {
        const updated = rows.filter(row => query.get('id') === `eq.${row.id}` && query.get('status') === `eq.${row.status}`
          && query.get('business_id') === `eq.${row.business_id}` && query.get('store_id') === `eq.${row.store_id}`);
        for (const row of updated) row.status = 'MATCHED';
        return Response.json(updated.map(row => ({ id: row.id })));
      }
      throw new Error(`Unexpected call: ${method} ${table}`);
    } },
  });
  return { calls, repo: new SupabasePaymentsRepository(db) };
}

const scope = { id: 'tx1', businessId, storeId };

it('measures matching persistence for 25 eligible expected payments', async () => {
  const { calls, repo } = setup(Array.from({ length: 25 }, (_, i) => expectedRow(String(i).padStart(3, '0'))));
  const match = matchTransaction(tx, await repo.listOpenExpectedPayments(businessId, storeId));
  expect(match.decision).toBe('MANUAL_REVIEW');
  const candidates = match.candidates.flatMap(({ id, evidence }) => evidence ? [{ id, evidence }] : []);
  expect(candidates).toHaveLength(25);
  await repo.persistExpectedPaymentMatch(scope, { status: 'MANUAL_REVIEW', candidates });
  const reads = calls.filter(call => call.method === 'GET').length;
  const writes = calls.length - reads;
  expect({ reads, writes }).toEqual({ reads: 2, writes: 1 });
  expect(calls[2]).toMatchObject({ method: 'POST', table: 'rpc/review_expected_payment_matches', body: {
    p_business_id: businessId, p_store_id: storeId, p_transaction_id: scope.id,
    p_candidates: candidates.map(({ id }) => ({ id, evidence: { score: 110, decision: 'MANUAL_REVIEW',
      amount: 1250, currency: 'ARS', reference: `pedido ${id}`, created_at: createdAt, expires_at: expiresAt, provider: 'uala' } })),
  } });
  process.stdout.write(`Matching (N=25): ${reads} reads, ${writes} writes\n`);
});

it('paginates through a server cap below the requested size and sees references and expired WAITING rows on later pages', async () => {
  const rows = Array.from({ length: 501 }, (_, i) => expectedRow(String(i).padStart(3, '0'), { amount: 1, provider: null }));
  const expired = '2026-02-01T09:59:59.000Z';
  rows.push(expectedRow('501', { expires_at: expired, provider: null }));
  const { calls, repo } = setup([
    ...rows.toReversed(), expectedRow('foreign', { business_id: 'biz2' }),
    expectedRow('other-store', { store_id: 'store2' }), expectedRow('cancelled', { status: 'CANCELLED' }),
  ], 200);
  const candidates = await repo.listOpenExpectedPayments(businessId, storeId);
  expect(candidates.map(({ id }) => id)).toEqual(rows.map(({ id }) => id));
  expect(calls.map(({ query }) => query.get('id'))).toEqual([null, 'gt.199', 'gt.399', 'gt.501']);
  for (const { query } of calls) {
    expect(query.get('order')).toBe('id.asc');
    expect(query.has('expires_at')).toBe(false);
    expect(query.get('select')).not.toContain('match_candidates');
  }
  expect(matchTransaction(tx, candidates)).toMatchObject({ decision: 'SUGGESTED', expectedPaymentId: '501' });
  expect(matchTransaction({ ...tx, externalReference: '500' }, candidates))
    .toMatchObject({ decision: 'AUTO', expectedPaymentId: '500' });
});

it('does not update a row resolved after candidate selection or link its transaction', async () => {
  const expected = expectedRow('ep1');
  const { calls, repo } = setup([expected]);
  expect(matchTransaction(tx, await repo.listOpenExpectedPayments(businessId, storeId)))
    .toMatchObject({ decision: 'AUTO', expectedPaymentId: 'ep1' });
  expected.status = 'CANCELLED';
  await repo.persistExpectedPaymentMatch(scope, { status: 'MATCHED', id: 'ep1' });
  const writes = calls.filter(call => call.method !== 'GET');
  expect(writes.map(({ method, table }) => [method, table])).toEqual([['PATCH', 'expected_payments']]);
  expect(Object.fromEntries(writes[0].query)).toEqual({
    id: 'eq.ep1', business_id: 'eq.biz1', store_id: 'eq.store1', status: 'eq.WAITING', select: 'id',
  });
  expect(expected.status).toBe('CANCELLED');
});
