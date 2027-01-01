import { beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { tenantDatabase, uuid } from '../database'
import { audit_logs, webhook_events } from '@/db/schema'
import { POST } from '@/app/api/webhooks/replay/route'

const mocks = vi.hoisted(() => ({ profile: vi.fn(), client: vi.fn() }))
vi.mock('@/lib/server/session', async original => ({
  ...await original<typeof import('@/lib/server/session')>(),
  getSessionProfile: mocks.profile, getServiceClient: mocks.client,
}))

let fixture: Awaited<ReturnType<typeof tenantDatabase>>
beforeAll(async () => { fixture = await tenantDatabase() }, 30000)
const request = () => new NextRequest('https://example.test/api/webhooks/replay', {
  method: 'POST', body: JSON.stringify({ id: uuid(7) }),
})
const owner = { userId: uuid(3), role: 'owner', businessId: uuid(1), assignedStoreId: null }
beforeEach(async () => {
  mocks.client.mockReturnValue(fixture.store)
  mocks.profile.mockResolvedValue(owner)
  await fixture.db.delete(audit_logs)
  await fixture.db.delete(webhook_events)
  await fixture.db.insert(webhook_events).values({
    id: uuid(7), provider: 'mock', connection_id: uuid(4), status: 'DEAD', payload: {}, dedupe_key: 'replay',
  })
})
it('requeues and audits a dead event belonging to the owner tenant', async () => {
  expect((await POST(request())).status).toBe(200)
  expect(await fixture.db.select().from(webhook_events)).toMatchObject([{ status: 'PENDING' }])
  expect(await fixture.db.select().from(audit_logs)).toMatchObject([{ business_id: uuid(1), user_id: uuid(3), entity_id: uuid(7) }])
  expect((await POST(request())).status).toBe(404)
})
it.each([
  ['cross-tenant replay', { ...owner, businessId: uuid(2) }, 404],
  ['non-owner callers', { ...owner, role: 'employee', assignedStoreId: uuid(8) }, 403],
])('denies %s without requeueing', async (_, profile, status) => {
  mocks.profile.mockResolvedValue(profile)
  expect((await POST(request())).status).toBe(status)
  expect(await fixture.db.select().from(webhook_events)).toMatchObject([{ status: 'DEAD' }])
  expect(await fixture.db.select().from(audit_logs)).toEqual([])
})
