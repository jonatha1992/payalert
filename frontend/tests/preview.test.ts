import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { testDatabase } from './database';
import { expected_payments, transactions, web_sso_identities, users } from '@/db/schema';
import { eq } from 'drizzle-orm';

it('seeds a linked owner and today’s matched payment on the real migrations', async () => {
  const { client, db } = await testDatabase();
  await client.exec(readFileSync('../deploy/preview/seed.sql', 'utf8'));
  const owners = await db.select().from(users).innerJoin(web_sso_identities, eq(users.id, web_sso_identities.payalert_user_id));
  expect(owners).toMatchObject([{ users: { role: 'owner', email: 'owner@payalert.test' } }]);
  const rows = await db.select().from(expected_payments).innerJoin(transactions, eq(expected_payments.matched_transaction_id, transactions.id));
  expect(rows).toMatchObject([{ expected_payments: { status: 'MATCHED', amount: 1250 },
    transactions: { status: 'completed', business_id: owners[0].users.business_id } }]);
  expect(Date.parse(rows[0].transactions.created_at!)).toBeGreaterThan(Date.now() - 60000);
}, 30000);
