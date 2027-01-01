import { tenantDatabase, uuid } from '../database'
import { audit_logs } from '@/db/schema'
import { describe, expect, it } from 'vitest';
import { recordAuditEvent } from '@/lib/server/audit';

describe('manual resolution audit payload', () => {
  it('records outcome details through the shared audit writer', async () => {
    const { store: db } = await tenantDatabase()
    await recordAuditEvent(db, { businessId: uuid(1), actorId: uuid(3), action: 'MANUAL_RESOLUTION',
      entityType: 'expected_payment', entityId: uuid(8),
      newData: { transaction_id: 'tx1', resolution: 'matched', amount: 1250, currency: 'ARS', reference: null } });
    expect(await db.db.select().from(audit_logs)).toMatchObject([{
      business_id: uuid(1), user_id: uuid(3), action: 'MANUAL_RESOLUTION', entity_id: uuid(8),
      new_data: { transaction_id: 'tx1', resolution: 'matched', amount: 1250, currency: 'ARS', reference: null },
    }]);
  }, 30000);
});
