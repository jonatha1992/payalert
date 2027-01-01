import { testDatabase, uuid } from '../database';
import { users } from '@/db/schema';
import { NextRequest } from 'next/server';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ profile: vi.fn() }))
let fixture: Awaited<ReturnType<typeof testDatabase>>
beforeAll(async () => { fixture = await testDatabase() }, 30000)
vi.mock('@/lib/server/session', () => ({
  getSessionProfile: db.profile,
  getServiceClient: () => fixture.store,
  scopeErrorResponse: (error: unknown) => error instanceof Error && 'status' in error
    ? Response.json({ error: error.message }, { status: Number(error.status) }) : null,
}));

import { GET } from '@/app/api/admin/users/route';

const request = (params = '') => new NextRequest(`https://payalert.test/api/admin/users${params}`);
const admin = { userId: 'admin', role: 'admin', businessId: null, assignedStoreId: null };

describe('GET /api/admin/users', () => {
  beforeEach(async () => {
    db.profile.mockResolvedValue(admin);
    await fixture.db.delete(users)
    fixture.queries.length = 0
  });
  async function seed(n: number) {
    await fixture.db.insert(users).values(Array.from({ length: n }, (_, i) => ({
      id: uuid(i), email: i + '@example.test', role: 'employee', created_at: '2026-01-01T00:00:00Z',
    })))
    fixture.queries.length = 0
  }

  it('rejects missing sessions and non-admins before querying users', async () => {
    db.profile.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...admin, role: 'owner', businessId: 'biz' });
    expect((await GET(request())).status).toBe(401);
    expect((await GET(request())).status).toBe(403);
    expect(fixture.queries).toHaveLength(0);
  });

  it('returns exact totals and a stable requested range for platform admins', async () => {
    await seed(42)
    const response = await GET(request('?page=3&pageSize=10&role=employee'));
    expect(response.status).toBe(200);
    const body = await response.json()
    expect(body).toMatchObject({ total: 42, page: 3, pageSize: 10 })
    expect(body.users.map((user: {id: string}) => user.id)).toEqual(Array.from({length: 10}, (_, i) => uuid(21-i)))
    const page = fixture.queries.find(q => q.text.includes('order by'))!
    expect(page.text).toContain('left join "businesses"')
    expect(page.text).toMatch(/order by .*"created_at" desc, .*"id" desc/)
    expect(page.params).toEqual(['employee', 10, 20])
  });

  it('uses the default size and recovers the count for a page past the end', async () => {
    await seed(22)
    expect(await (await GET(request('?page=2'))).json()).toEqual({ users: [], total: 22, page: 2, pageSize: 50 });
    expect(fixture.queries.find(q => q.text.includes('order by'))?.params).toEqual([50, 50]);
  });

  it('applies a full-name search before fetching the page and counting', async () => {
    await fixture.db.insert(users).values([
      { id: uuid(1), email: 'a@example.test', first_name: 'Ana', last_name: 'Pérez', role: 'employee' },
      { id: uuid(2), email: 'b@example.test', first_name: 'Ana', last_name: 'Otro', role: 'employee' },
    ])
    const response = await GET(request('?search=Ana%20P%C3%A9rez'))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ users: [{ id: uuid(1) }], total: 1, page: 1, pageSize: 50 })
    const statements = fixture.queries.filter(q => q.text.startsWith('select'))
    expect(statements).toHaveLength(2)
    for (const q of statements) expect(q.params).toEqual(expect.arrayContaining(['%Ana%', '%Pérez%']))
  }, 30000);

  it.each(['?page=0', '?page=1.5', '?page=1e2', '?page=99999999999999', '?pageSize=101', '?pageSize=', '?pageSize=abc'])('returns 400 for %s', async (params) => {
    expect((await GET(request(params))).status).toBe(400);
    expect(fixture.queries).toHaveLength(0);
  });
});
