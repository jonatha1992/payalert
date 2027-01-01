import { beforeAll } from 'vitest'
import { tenantDatabase, uuid } from '../database'
let fixture: Awaited<ReturnType<typeof tenantDatabase>>
beforeAll(async () => { fixture = await tenantDatabase() }, 30000)
import { client_apps } from '@/db/schema'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { NextRequest } from 'next/server';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/server/session', () => ({ getServiceClient: () => fixture.store }));

import { authenticateClientApp } from '../../lib/server/hubAuth';

const validKey = 'client-secret';
const app = { id: uuid(5), business_id: uuid(1), connection_id: uuid(4), allowed_origins: ['https://shop.test'], active: true };
const request = (authorization: string | null = `Bearer ${validKey}`, origin: string | null = 'https://shop.test') => {
  const headers = new Headers();
  if (authorization) headers.set('authorization', authorization);
  if (origin) headers.set('origin', origin);
  return new NextRequest('https://api.test/api/v1/charges/booking-1', { headers });
};

describe('authenticateClientApp', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    await fixture.db.update(client_apps).set({ ...app, api_key_hash: createHash('sha256').update(validKey).digest('hex') }).where(eq(client_apps.id, app.id));
    fixture.queries.length = 0;
  });

  it('authenticates an active app using the SHA-256 API-key hash', async () => {
    const result = await authenticateClientApp(request());
    expect(result.app).toMatchObject(app);
    expect(result.response).toBeNull();
    expect(fixture.queries[0].params[0]).toBe(createHash('sha256').update(validKey).digest('hex'));
  });

  it('rejects an invalid API key with a generic 401', async () => {

    const result = await authenticateClientApp(request('Bearer wrong-key'));
    expect(result.app).toBeNull();
    expect(result.response?.status).toBe(401);
    expect(await result.response?.json()).toEqual({ error: 'unauthorized' });
  });

  it('rejects an inactive app with the same generic 401', async () => {
    await fixture.db.update(client_apps).set({ active: false });
    const result = await authenticateClientApp(request());
    expect(result.app).toBeNull();
    expect(result.response?.status).toBe(401);
    expect(await result.response?.json()).toEqual({ error: 'unauthorized' });
  });

  it('rejects an Origin outside the app allowlist with a generic 403', async () => {
    const result = await authenticateClientApp(request(undefined, 'https://evil.test'));
    expect(result.app).toBeNull();
    expect(result.response?.status).toBe(403);
    expect(await result.response?.json()).toEqual({ error: 'forbidden' });
  });

  it('rejects a missing Authorization header with 401 without querying apps', async () => {
    const result = await authenticateClientApp(request(null));
    expect(result.app).toBeNull();
    expect(result.response?.status).toBe(401);
    expect(fixture.queries).toHaveLength(0);
  });
});
