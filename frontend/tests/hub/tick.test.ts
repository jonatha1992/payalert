import { beforeAll } from 'vitest'
import { tenantDatabase, uuid } from '../database'
let fixture: Awaited<ReturnType<typeof tenantDatabase>>
beforeAll(async () => { fixture = await tenantDatabase() }, 30000)
import { charge } from '../database'
import { hub_charges } from '@/db/schema'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
vi.mock('@/lib/server/session', () => ({ getServiceClient: () => fixture.store }))
const writes = () => fixture.queries.filter(q => q.text.startsWith('update "hub_charges"'))
const deletes = () => fixture.queries.filter(q => q.text.startsWith('delete from "hub_charges"'))
const saved = () => fixture.db.select().from(hub_charges).orderBy(hub_charges.id)
import { POST } from '@/app/api/internal/hub-tick/route';
const req = (secret: string) => new NextRequest('https://api.test/api/internal/hub-tick', { method: 'POST', headers: { 'x-hub-cron-secret': secret } });
describe('POST /api/internal/hub-tick', () => {
  beforeEach(async () => {
    await fixture.db.delete(hub_charges)
    await fixture.db.insert(hub_charges).values([
      { ...charge(1), expires_at: '2000-01-01T00:00:00Z' },
      { ...charge(2, 'creating'), created_at: new Date(Date.now() - 301000).toISOString() },
      charge(3, 'creating'),
    ])
    fixture.queries.length = 0
    vi.stubEnv('HUB_CRON_SECRET', 'cron-secret');
  });
  afterEach(() => vi.unstubAllEnvs());
  it('rejects an invalid cron secret without querying charges', async () => { expect((await POST(req('wrong'))).status).toBe(401); expect(fixture.queries).toHaveLength(0); });
  it('expires only the hub charge with a pending-to-expired CAS', async () => {
    const response = await POST(req('cron-secret'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ expired: 1, staleCreating: 1, reconciledRefunds: 0 });
    expect(await saved()).toMatchObject([{ id: uuid(1), status: 'expired', last_error: null, updated_at: expect.any(String) }, { id: uuid(3), status: 'creating' }])
    expect(fixture.queries.every(q => q.text.includes('hub_charges'))).toBe(true)
    expect(deletes()).toHaveLength(1);
  });
  it('counts no expiration when the batch CAS loses', async () => {
    await fixture.client.exec(`CREATE FUNCTION lose_cas() RETURNS trigger LANGUAGE plpgsql AS $fn$
      BEGIN
        IF NEW.status = 'expired' THEN
          UPDATE hub_charges SET status = 'approved' WHERE id = OLD.id;
          RETURN NULL;
        END IF;
        RETURN NEW;
      END $fn$;
      CREATE TRIGGER lose_cas BEFORE UPDATE ON hub_charges FOR EACH ROW EXECUTE FUNCTION lose_cas()`)
    const response = await POST(req('cron-secret'));
    expect(await response.json()).toMatchObject({ expired: 0 });
    await fixture.client.exec('DROP TRIGGER lose_cas ON hub_charges')
    expect((await saved())[0].status).toBe('approved')
    expect(writes()).toHaveLength(1);
    expect(deletes()).toHaveLength(1);
  });
  it('does not retry Firestore synchronization rows', async () => { const response = await POST(req('cron-secret')); expect(fixture.queries.some(q => q.text.includes('where "hub_charges"."firestore_synced"'))).toBe(false); expect(await response.json()).not.toHaveProperty('retried'); });
  it('deletes creating claims older than five minutes', async () => {
    const response = await POST(req('cron-secret'));
    expect(response.status).toBe(200);
    expect((await response.json()).staleCreating).toBe(1); expect(Date.now() - Date.parse(String(deletes()[0].params.at(-1)))).toBeGreaterThanOrEqual(300_000);
  });

  it('does not mark charges synced or touch Firestore', async () => {
    await POST(req('cron-secret'));
    expect((await saved()).every(row => !row.firestore_synced)).toBe(true);
    expect(fixture.queries.some(q => q.text.includes('where "hub_charges"."firestore_synced"'))).toBe(false);
  });
});
