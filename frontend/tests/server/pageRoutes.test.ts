import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  profile: vi.fn(), from: vi.fn(), select: vi.fn(), eq: vi.fn(), neq: vi.fn(), order: vi.fn(),
  maybeSingle: vi.fn(), insert: vi.fn(), update: vi.fn(), delete: vi.fn(),
  createUser: vi.fn(), deleteUser: vi.fn(),
}));
vi.mock('@/lib/server/session', () => ({
  getSessionProfile: db.profile,
  getServiceClient: () => ({ ...db, auth: { admin: { createUser: db.createUser, deleteUser: db.deleteUser } } }),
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
const owner = { userId: 'owner', role: 'owner', businessId: 'session-business', assignedStoreId: null };
const employee = { ...owner, role: 'employee', assignedStoreId: id };
const context = { params: Promise.resolve({ id }) };
const request = (path: string, method = 'GET', body?: Record<string, unknown>) => new NextRequest(`https://payalert.test/api/${path}`, {
  method, ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
});

describe('page API scope', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    db.profile.mockResolvedValue(owner);
    for (const method of [db.from, db.select, db.eq, db.neq, db.update, db.delete]) method.mockReturnValue(db);
    db.order.mockResolvedValue({ data: [], error: null });
    db.maybeSingle.mockResolvedValue({ data: { id, name: 'Centro' }, error: null });
    db.insert.mockResolvedValue({ error: null });
  });

  it('denies unauthorized callers before accessing the database', async () => {
    db.profile.mockResolvedValueOnce(null).mockResolvedValueOnce(employee);
    expect((await listStores(request('stores'))).status).toBe(401);
    expect((await createStore(request('stores', 'POST', { name: 'Centro' }))).status).toBe(403);
    expect((await getAdminBusiness(request(`admin/businesses/${id}`), context)).status).toBe(403);
    expect(db.from).not.toHaveBeenCalled();
  });

  it('uses the session business for store listings and inserts, not input', async () => {
    expect((await listStores(request('stores?details=true&business_id=other'))).status).toBe(200);
    expect(db.eq).toHaveBeenCalledExactlyOnceWith('business_id', owner.businessId);
    expect((await createStore(request('stores', 'POST', { name: 'Centro', business_id: 'other', is_active: false }))).status).toBe(200);
    expect(db.insert).toHaveBeenCalledWith({ name: 'Centro', business_id: owner.businessId, is_active: true, address: '', phone: '' });
  });

  it('lets an employee read only the assigned store in the session business', async () => {
    db.profile.mockResolvedValue(employee);
    const other = 'c75fd1b7-c611-428c-935c-7dbc0ff3a63b';
    expect((await getStore(request(`stores/${other}`), { params: Promise.resolve({ id: other }) })).status).toBe(403);
    expect(db.from).not.toHaveBeenCalled();
    const response = await getStore(request(`stores/${id}?businessId=other`), context);
    expect(response.status).toBe(200);
    expect(db.eq.mock.calls).toEqual([['business_id', owner.businessId], ['id', id]]);
    expect(db.select).toHaveBeenCalledExactlyOnceWith('name');
  });

  it('scopes employee list, edit and delete by both tenant and role', async () => {
    expect((await listEmployees(request('employees?businessId=other'))).status).toBe(200);
    expect((await editEmployee(request(`employees/${id}`, 'PATCH', { first_name: 'Ana', last_name: 'Pérez', role: 'admin' }), context)).status).toBe(200);
    expect(db.update).toHaveBeenCalledExactlyOnceWith({ first_name: 'Ana', last_name: 'Pérez', assigned_store_id: null });
    expect((await deleteEmployee(request(`employees/${id}`, 'DELETE'), context)).status).toBe(200);
    expect(db.eq.mock.calls).toEqual([
      ['business_id', owner.businessId], ['role', 'employee'],
      ['business_id', owner.businessId], ['role', 'employee'], ['id', id],
      ['business_id', owner.businessId], ['role', 'employee'], ['id', id],
    ]);
  });

  it('rejects a foreign store before provisioning the employee', async () => {
    db.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    const response = await createEmployee(request('employees', 'POST', { first_name: 'Ana', last_name: 'Pérez', email: 'user@example.test', password: 'abcdefgh', assigned_store_id: id }));
    expect(response.status).toBe(403);
    expect(db.eq.mock.calls).toEqual([['business_id', owner.businessId], ['id', id]]);
    expect(db.createUser).not.toHaveBeenCalled();
  });

  it('rolls back a new auth user when its scoped profile cannot be saved', async () => {
    db.createUser.mockResolvedValueOnce({ data: { user: { id } }, error: null });
    db.insert.mockResolvedValueOnce({ error: { code: 'db_failure' } });
    db.deleteUser.mockResolvedValueOnce({ error: null });
    const response = await createEmployee(request('employees', 'POST', { first_name: 'Ana', last_name: 'Pérez', email: 'user@example.test', password: 'abcdefgh', business_id: 'other' }));
    expect(response.status).toBe(500);
    expect(db.insert).toHaveBeenCalledWith(expect.objectContaining({ id, role: 'employee', business_id: owner.businessId }));
    expect(db.deleteUser).toHaveBeenCalledExactlyOnceWith(id);
  });

  it('cannot delete income or expenses outside the session business', async () => {
    db.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    expect((await deleteExpense(request(`expenses/${id}?businessId=other`, 'DELETE'), context)).status).toBe(404);
    expect(db.eq.mock.calls).toEqual([['business_id', owner.businessId], ['type', 'expense'], ['id', id]]);
  });

  it('resolves business settings using only the session business', async () => {
    expect((await getBusiness(request('business?id=other'))).status).toBe(200);
    expect(db.eq).toHaveBeenCalledExactlyOnceWith('id', owner.businessId);
  });

  it('rejects anonymous reports and refuses a store outside the session business', async () => {
    db.profile.mockResolvedValueOnce(null);
    expect((await getReport(request('reports?businessId=other'))).status).toBe(401);
    expect(db.from).not.toHaveBeenCalled();
    db.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    expect((await getReport(request(`reports?businessId=other&storeId=${id}`))).status).toBe(403);
    expect(db.eq.mock.calls).toEqual([['business_id', owner.businessId], ['id', id]]);
    expect(db.from).not.toHaveBeenCalledWith('transactions');
  });
});
