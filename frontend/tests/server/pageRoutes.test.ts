import { beforeAll } from 'vitest'
import { tenantDatabase, uuid } from '../database'
let fixture: Awaited<ReturnType<typeof tenantDatabase>>
beforeAll(async () => { fixture = await tenantDatabase() }, 30000)
import { users, stores, transactions } from '@/db/schema'
import { eq } from 'drizzle-orm'
const employeeRow = async () => (await fixture.db.select().from(users).where(eq(users.id, id)))[0]
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  profile: vi.fn(),
}));
vi.mock('@/lib/server/session', () => ({
  getSessionProfile: db.profile,
  getServiceClient: () => fixture.store,
  scopeErrorResponse: (error: unknown) => error instanceof Error && 'status' in error
    ? Response.json({ error: error.message }, { status: Number(error.status) }) : null,
}));

import { GET as listStores, POST as createStore } from '@/app/api/stores/route';
import { GET as getStore } from '@/app/api/stores/[id]/route';
import { GET as listEmployees, POST as createEmployee } from '@/app/api/employees/route';
import { DELETE as deleteEmployee, PATCH as editEmployee } from '@/app/api/employees/[id]/route';
import { DELETE as deleteExpense } from '@/app/api/expenses/[id]/route';
import { GET as getBusiness } from '@/app/api/business/route';
import { GET as getAdminBusiness } from '@/app/api/admin/businesses/[id]/route';
import { GET as getReport } from '@/app/api/reports/route';

const id = 'b75fd1b7-c611-428c-935c-7dbc0ff3a63b';
const owner = { userId: 'owner', role: 'owner', businessId: uuid(1), assignedStoreId: null };
const employee = { ...owner, role: 'employee', assignedStoreId: id };
const context = { params: Promise.resolve({ id }) };
const request = (path: string, method = 'GET', body?: Record<string, unknown>) => new NextRequest(`https://payalert.test/api/${path}`, {
  method, ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
});

describe('page API scope', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    db.profile.mockResolvedValue(owner);
    await fixture.db.delete(stores)
    await fixture.db.delete(users).where(eq(users.id, id))
    await fixture.db.insert(users).values({ id, business_id: uuid(1), email: 'employee@example.test', role: 'employee' })
    fixture.queries.length = 0
  });

  it('denies unauthorized callers before accessing the database', async () => {
    db.profile.mockResolvedValueOnce(null).mockResolvedValueOnce(employee);
    expect((await listStores(request('stores'))).status).toBe(401);
    expect((await createStore(request('stores', 'POST', { name: 'Centro' }))).status).toBe(403);
    expect((await getAdminBusiness(request(`admin/businesses/${id}`), context)).status).toBe(403);
    expect(fixture.queries).toHaveLength(0);
  });

  it('uses the session business for store listings and inserts, not input', async () => {
    expect((await listStores(request('stores?details=true&business_id=other'))).status).toBe(200);
    expect(fixture.queries[0].params).toContain(owner.businessId);
    expect((await createStore(request('stores', 'POST', { name: 'Centro', business_id: 'other', is_active: false }))).status).toBe(200);
    expect(await fixture.db.select().from(stores)).toMatchObject([{ name: 'Centro', business_id: owner.businessId, is_active: true, address: '', phone: '' }]);
  });

  it('lets an employee read only the assigned store in the session business', async () => {
    await fixture.db.insert(stores).values({ id, business_id: uuid(1), name: 'Centro' })
    fixture.queries.length = 0
    db.profile.mockResolvedValue(employee);
    const other = 'c75fd1b7-c611-428c-935c-7dbc0ff3a63b';
    expect((await getStore(request(`stores/${other}`), { params: Promise.resolve({ id: other }) })).status).toBe(403);
    expect(fixture.queries).toHaveLength(0);
    const response = await getStore(request(`stores/${id}?businessId=other`), context);
    expect(response.status).toBe(200);
    expect(fixture.queries[0].params.slice(0, 2)).toEqual([owner.businessId, id]);
    expect(fixture.queries[0].text).toContain('select "name" from "stores"');
  });

  it('scopes employee list, edit and delete by both tenant and role', async () => {
    expect((await listEmployees(request('employees?businessId=other'))).status).toBe(200);
    expect((await editEmployee(request(`employees/${id}`, 'PATCH', { first_name: 'Ana', last_name: 'Pérez', role: 'admin' }), context)).status).toBe(200);
    expect(await employeeRow()).toMatchObject({ role: 'employee', first_name: 'Ana', last_name: 'Pérez', assigned_store_id: null });
    expect((await deleteEmployee(request(`employees/${id}`, 'DELETE'), context)).status).toBe(200);
    const scoped = fixture.queries.filter(q => q.params.includes('employee'))
    expect(scoped).toHaveLength(3)
    for (const q of scoped) expect(q.params).toContain(owner.businessId)
    expect(scoped.slice(1).every(q => q.params.includes(id))).toBe(true)
    expect(await employeeRow()).toBeUndefined()
  });

  it('rejects a foreign store before provisioning the employee', async () => {
    const response = await createEmployee(request('employees', 'POST', { first_name: 'Ana', last_name: 'Pérez', email: 'user@example.test', assigned_store_id: id }));
    expect(response.status).toBe(403);
    expect(fixture.queries[0].params.slice(0, 2)).toEqual([owner.businessId, id]);
  });

  it('creates only a local profile in the owner business', async () => {
    const response = await createEmployee(request('employees', 'POST', { first_name: 'Ana', last_name: 'Pérez', email: 'user@example.test', business_id: 'other' }));
    expect(response.status).toBe(200);
    expect(fixture.queries.find(q => q.text.startsWith('insert into "users"'))?.params).toEqual(expect.arrayContaining(['user@example.test', 'employee', owner.businessId]))
    expect((await employeeRow()).email).toBe('employee@example.test')
  });

  it('cannot delete income or expenses outside the session business', async () => {
    await fixture.db.insert(transactions).values({ id, business_id: uuid(1), type: 'income', amount: 1 })
    expect((await deleteExpense(request(`expenses/${id}?businessId=other`, 'DELETE'), context)).status).toBe(404);
    expect(fixture.queries.at(-1)?.params).toEqual([owner.businessId, 'expense', id])
    expect(await fixture.db.select().from(transactions)).toHaveLength(1)
  });

  it('resolves business settings using only the session business', async () => {
    expect((await getBusiness(request('business?id=other'))).status).toBe(200);
    expect(fixture.queries[0].params[0]).toBe(owner.businessId);
  });

  it('rejects anonymous reports and refuses a store outside the session business', async () => {
    db.profile.mockResolvedValueOnce(null);
    expect((await getReport(request('reports?businessId=other'))).status).toBe(401);
    expect(fixture.queries).toHaveLength(0);
    expect((await getReport(request(`reports?businessId=other&storeId=${id}`))).status).toBe(403);
    expect(fixture.queries[0].params.slice(0, 2)).toEqual([owner.businessId, id]);
    expect(fixture.queries.some(q => q.text.includes('transactions'))).toBe(false);
  });
});
