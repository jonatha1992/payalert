import { beforeAll } from 'vitest'
import { tenantDatabase, uuid } from './database'
let fixture: Awaited<ReturnType<typeof tenantDatabase>>
beforeAll(async () => { fixture = await tenantDatabase() }, 30000)
import { stores, users, businesses, audit_logs } from '@/db/schema'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const state = vi.hoisted(() => ({
  profile: null as { userId: string; role: string; businessId: string | null; assignedStoreId: string | null } | null,

}));
vi.mock('@/lib/server/session', () => ({
  getSessionProfile: async () => state.profile,
  getServiceClient: () => fixture.store,
  assertStoreInBusiness: async (store: string, business: string) => {
    const result = await fixture.store.table('stores').select('id').eq('id', store).eq('business_id', business).single()
    if (result.error) throw result.error
  },
}));
import { PATCH } from '@/app/api/admin/users/[id]/route';
const biz = '11111111-1111-4111-8111-111111111111';
const store = '22222222-2222-4222-8222-222222222222';
const admin = { userId: uuid(11), role: 'admin', businessId: null, assignedStoreId: null };
const user = { id: uuid(10), role: 'owner', business_id: biz, assigned_store_id: null };
function request(body: unknown) { return new NextRequest('https://payalert.test/api/admin/users/target-1', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); }
const valid = { systemRole: 'user', businessRole: 'employee', business_id: biz, assigned_store_id: store };

describe('admin users API', () => {
  beforeEach(async () => {
    state.profile = admin
    await fixture.db.delete(audit_logs)
    await fixture.db.delete(users)
    await fixture.db.insert(businesses).values({ id: biz, name: 'A' }).onConflictDoNothing()
    await fixture.db.insert(stores).values({ id: store, business_id: biz, name: 'A' }).onConflictDoNothing()
    await fixture.db.insert(users).values([{ ...user, email: 'owner@example.test' },
      { id: uuid(11), email: 'admin@example.test', role: 'admin' }, { id: uuid(12), email: 'other@example.test', role: 'admin' }])
  });
  it('denies non-admin callers with 403', async () => { state.profile = { ...admin, role: 'owner' }; expect((await PATCH(request(valid), { params: Promise.resolve({ id: user.id }) })).status).toBe(403); });
  it('prevents demoting the last administrator', async () => { await fixture.db.delete(users).where(eq(users.role, 'admin')); await fixture.db.update(users).set({ role: 'admin' }); const response = await PATCH(request({ systemRole: 'user', businessRole: 'owner', business_id: biz }), { params: Promise.resolve({ id: user.id }) }); expect(response.status).toBe(409); });
  it('prevents changing own role', async () => { const response = await PATCH(new NextRequest('https://payalert.test/api/admin/users/admin-1', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(valid) }), { params: Promise.resolve({ id: uuid(11) }) }); expect(response.status).toBe(409); });
  it('requires an assigned store for employees', async () => { const response = await PATCH(request({ systemRole: 'user', businessRole: 'employee', business_id: biz }), { params: Promise.resolve({ id: user.id }) }); expect(response.status).toBe(400); });
  it('updates role and writes audit containing old and new roles', async () => { const response = await PATCH(request(valid), { params: Promise.resolve({ id: user.id }) }); expect(response.status).toBe(200); expect((await fixture.db.select().from(users).where(eq(users.id, user.id)))[0]).toMatchObject({ role: 'employee', business_id: biz, assigned_store_id: store }); const audit = await fixture.db.select().from(audit_logs); expect(audit).toHaveLength(1); expect(audit[0].new_data).toMatchObject({ previous_role: 'owner', role: 'employee' }); });
});
