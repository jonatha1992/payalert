import { beforeAll, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { tenantDatabase, uuid } from '../database'
import { users, web_sso_identities } from '@/db/schema'
import { getSessionProfile } from '@/lib/server/session'
import { webSsoStore } from '@/lib/server/webSsoStore'

let fixture: Awaited<ReturnType<typeof tenantDatabase>>
vi.mock('@/lib/server/db', () => ({ getServiceClient: () => fixture.store }))
beforeAll(async () => { fixture = await tenantDatabase() }, 30000)

it.each(['update', 'delete'])('rejects unfiltered %s before dispatch', async operation => {
  fixture.queries.length = 0
  const query = fixture.store.table('users')
  const { error } = await (operation === 'delete' ? query.delete() : query.update({ role: 'admin' }))
  expect(error?.message).toBe('Refusing to ' + operation + ' every row of users')
  expect(fixture.queries).toHaveLength(0)
})

it('rejects malformed bearer without a lookup', async () => {
  const req = new NextRequest('https://example.test/api/integrations', { headers: { authorization: 'Bearer invalid.jwt' } })
  fixture.queries.length = 0
  expect(await getSessionProfile(req)).toBeNull()
  expect(fixture.queries).toHaveLength(0)
})

it('requires a linked user and a known role', async () => {
  const store = webSsoStore(new AbortController().signal)
  expect(await store.profile('missing')).toBeNull()
  await fixture.db.insert(web_sso_identities).values({ control_apps_user_id: 'linked', payalert_user_id: uuid(3) })
  expect(await store.profile('linked')).toMatchObject({ userId: uuid(3), role: 'owner', businessId: uuid(1) })
  await fixture.client.exec('ALTER TABLE users DROP CONSTRAINT users_role_check')
  await fixture.db.update(users).set({ role: 'mystery' })
  await expect(store.profile('linked')).rejects.toThrow()
})
