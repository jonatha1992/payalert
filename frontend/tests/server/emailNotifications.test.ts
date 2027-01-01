import { describe, expect, it, vi } from 'vitest';
import { testDatabase, uuid } from '../database';
import * as schema from '@/db/schema';
import type { CorreoCentralClient } from '@/lib/server/correoCentral';
import { sendPaymentEmailToBusiness } from '@/lib/server/emailNotifications';

async function recipients(users: (typeof schema.users.$inferInsert)[], prefs: { user_id: string; email_enabled: boolean }[]) {
  const { db, store } = await testDatabase()
  await db.insert(schema.businesses).values({ id: uuid(1), name: 'A' })
  await db.insert(schema.stores).values([uuid(2), uuid(3)].map(id => ({ id, business_id: uuid(1), name: id })))
  await db.insert(schema.users).values(users.map(row => ({ ...row, business_id: uuid(1) })))
  await db.insert(schema.user_notification_preferences).values(prefs.map(row => ({ ...row, business_id: uuid(1) })))
  return store
}

describe('sendPaymentEmailToBusiness', () => {
  const notification = {
    transactionId: 'tx-123',
    amount: 15000,
    currency: 'ARS',
    provider: 'mercado_pago' as const,
    occurredAt: '2026-11-23T12:00:00.000Z',
  };

  it('returns zero counts without querying db when correo-central is not configured', async () => {
    const client: CorreoCentralClient = {
      isConfigured: () => false,
      send: vi.fn(),
    };
    const { store: db, queries } = await testDatabase();

    const result = await sendPaymentEmailToBusiness({ businessId: '00000000-0000-4000-8000-000000000001' }, notification, { db, client });

    expect(result).toEqual({ sent: 0, failed: 0, total: 0 });
    expect(queries).toHaveLength(0);
    expect(client.send).not.toHaveBeenCalled();
  }, 30000);

  it('sends only to scoped users who opted into email_enabled', async () => {
    const send = vi.fn().mockResolvedValue({ ok: true, id: 're_1', from: 'PayAlert <avisos@tecnofusion.dev>', status: 'sent', replayed: false });
    const client: CorreoCentralClient = { isConfigured: () => true, send };
    const db = await recipients(
      [
        { id: '00000000-0000-4000-8000-000000000004', email: 'owner@ejemplo.com', role: 'owner', assigned_store_id: null },
        { id: '00000000-0000-4000-8000-000000000005', email: 'a@ejemplo.com', role: 'employee', assigned_store_id: '00000000-0000-4000-8000-000000000002' },
        { id: '00000000-0000-4000-8000-000000000006', email: 'b@ejemplo.com', role: 'employee', assigned_store_id: '00000000-0000-4000-8000-000000000003' },
        { id: '00000000-0000-4000-8000-000000000007', email: 'off@ejemplo.com', role: 'owner', assigned_store_id: null },
      ],
      [
        { user_id: '00000000-0000-4000-8000-000000000004', email_enabled: true },
        { user_id: '00000000-0000-4000-8000-000000000005', email_enabled: true },
        { user_id: '00000000-0000-4000-8000-000000000006', email_enabled: true },
        { user_id: '00000000-0000-4000-8000-000000000007', email_enabled: false },
      ],
    );

    const result = await sendPaymentEmailToBusiness(
      { businessId: '00000000-0000-4000-8000-000000000001', storeId: '00000000-0000-4000-8000-000000000002' },
      notification,
      { db, client, appUrl: 'https://payalert.tecnofusion.dev' },
    );

    expect(result).toEqual({ sent: 2, failed: 0, total: 2 });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({
      to: 'owner@ejemplo.com',
      idempotencyKey: 'payment-tx-123-00000000-0000-4000-8000-000000000004',
    }));
    expect(send).toHaveBeenCalledWith(expect.objectContaining({
      to: 'a@ejemplo.com',
      idempotencyKey: 'payment-tx-123-00000000-0000-4000-8000-000000000005',
    }));
    const firstPayload = send.mock.calls[0][0];
    expect(firstPayload.subject).toContain('ARS');
    expect(firstPayload.text).toContain('Mercado Pago');
    expect(firstPayload.html).toContain('https://payalert.tecnofusion.dev/dashboard/terminal');
  }, 30000);

  it('counts failed deliveries without throwing', async () => {
    const send = vi.fn().mockResolvedValue({ ok: false, reason: 'http_error', status: 502 });
    const client: CorreoCentralClient = { isConfigured: () => true, send };
    const db = await recipients(
      [{ id: '00000000-0000-4000-8000-000000000008', email: 'owner@ejemplo.com', role: 'owner', assigned_store_id: null }],
      [{ user_id: '00000000-0000-4000-8000-000000000008', email_enabled: true }],
    );

    const result = await sendPaymentEmailToBusiness({ businessId: '00000000-0000-4000-8000-000000000001' }, notification, { db, client });

    expect(result).toEqual({ sent: 0, failed: 1, total: 1 });
  });
});
