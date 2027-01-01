import { testDatabase, uuid } from '../database';
import { businesses, stores, expected_payments, transactions } from '@/db/schema';
import { DataQuery } from '@/lib/server/dataQuery';
import { beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { expect, it } from 'vitest';
import { matchTransaction } from '@/lib/payments/matching';
import type { NormalizedTransaction } from '@/lib/payments/types';
import { PostgresPaymentsRepository } from '@/lib/server/paymentsRepository';

const businessId = uuid(1);
const storeId = uuid(2);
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

let fixture: Awaited<ReturnType<typeof testDatabase>>
beforeAll(async () => {
  fixture = await testDatabase()
  await fixture.db.insert(businesses).values([businessId, uuid(3)].map(id => ({ id, name: id })))
  await fixture.db.insert(stores).values([storeId, uuid(4)].map(id => ({ id, business_id: businessId, name: id })))
  await fixture.db.insert(transactions).values({ id: 'tx1', business_id: businessId, store_id: storeId, type: 'income', amount: 1250 })
}, 30000)
beforeEach(async () => { await fixture.db.delete(expected_payments) })
afterEach(() => { vi.restoreAllMocks() })

async function setup(rows: ReturnType<typeof expectedRow>[], cap = 1000) {
  await fixture.db.insert(expected_payments).values(rows)
  const limit = DataQuery.prototype.limit
  vi.spyOn(DataQuery.prototype, 'limit').mockImplementation(function(this: InstanceType<typeof DataQuery>, size) {
    return limit.call(this, Math.min(size, cap))
  })
  fixture.queries.length = 0
  return { calls: fixture.queries, repo: new PostgresPaymentsRepository(fixture.store) }
}

const scope = { id: 'tx1', businessId, storeId };

it('measures matching persistence for 25 eligible expected payments', async () => {
  const { calls, repo } = await setup(Array.from({ length: 25 }, (_, i) => expectedRow(uuid(i))));
  const match = matchTransaction(tx, await repo.listOpenExpectedPayments(businessId, storeId));
  expect(match.decision).toBe('MANUAL_REVIEW');
  const candidates = match.candidates.flatMap(({ id, evidence }) => evidence ? [{ id, evidence }] : []);
  expect(candidates).toHaveLength(25);
  await repo.persistExpectedPaymentMatch(scope, { status: 'MANUAL_REVIEW', candidates });
  expect(calls).toHaveLength(3);
  expect(calls.filter(c => c.text.includes('from "expected_payments"'))).toHaveLength(2);
  expect(calls[2].text).toContain('review_expected_payment_matches');
  const stored = await fixture.db.select().from(expected_payments)
  expect(stored).toHaveLength(25)
  for (const row of stored) expect(row).toMatchObject({ status: 'MANUAL_REVIEW', match_score: 110, match_candidates: [{
    transaction_id: scope.id, score: 110, decision: 'MANUAL_REVIEW', amount: 1250, currency: 'ARS',
    reference: 'pedido ' + row.id, created_at: createdAt, expires_at: expiresAt, provider: 'uala',
  }] });
});

it('paginates through a server cap below the requested size and sees references and expired WAITING rows on later pages', async () => {
  const rows = Array.from({ length: 501 }, (_, i) => expectedRow(uuid(i), { amount: 1, provider: null }));
  const expired = '2026-02-01T09:59:59.000Z';
  rows.push(expectedRow(uuid(501), { expires_at: expired, provider: null }));
  const { calls, repo } = await setup([
    ...rows.toReversed(), expectedRow(uuid(502), { business_id: uuid(3) }),
    expectedRow(uuid(503), { store_id: uuid(4) }), expectedRow(uuid(504), { status: 'CANCELLED' }),
  ], 200);
  const candidates = await repo.listOpenExpectedPayments(businessId, storeId);
  expect(candidates.map(({ id }) => id)).toEqual(rows.map(({ id }) => id));
  expect(calls.map(({ params }) => params.length === 5 ? params[3] : null)).toEqual([null, uuid(199), uuid(399), uuid(501)]);
  for (const { text } of calls) {
    expect(text).toMatch(/order by .*"id" asc/);
    expect(text.split('where')[1]).not.toContain('expires_at');
    expect(text).not.toContain('match_candidates');
  }
  expect(matchTransaction(tx, candidates)).toMatchObject({ decision: 'SUGGESTED', expectedPaymentId: uuid(501) });
  expect(matchTransaction({ ...tx, externalReference: uuid(500) }, candidates))
    .toMatchObject({ decision: 'AUTO', expectedPaymentId: uuid(500) });
});

it('does not update a row resolved after candidate selection or link its transaction', async () => {
  const expected = expectedRow(uuid(5));
  const { calls, repo } = await setup([expected]);
  expect(matchTransaction(tx, await repo.listOpenExpectedPayments(businessId, storeId)))
    .toMatchObject({ decision: 'AUTO', expectedPaymentId: uuid(5) });
  await fixture.db.update(expected_payments).set({ status: 'CANCELLED' });
  calls.length = 0;
  await repo.persistExpectedPaymentMatch(scope, { status: 'MATCHED', id: uuid(5) });
  const writes = calls.filter(call => call.text.startsWith('update'));
  expect(writes).toHaveLength(1);
  expect(writes[0].params).toEqual(expect.arrayContaining([uuid(5), businessId, storeId, 'WAITING']));
  expect((await fixture.db.select().from(expected_payments))[0].status).toBe('CANCELLED');
  expect((await fixture.db.select().from(transactions))[0].expected_payment_id).toBeNull();
});
