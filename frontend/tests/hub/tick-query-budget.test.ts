import { createClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';
import { afterEach, expect, it, vi } from 'vitest';
import { getServiceClient } from '@/lib/server/session';
import { POST } from '@/app/api/internal/hub-tick/route';

vi.mock('@/lib/server/session', () => ({ getServiceClient: vi.fn() }));

afterEach(() => vi.unstubAllEnvs());

it.each([
  { total: 100, serverCap: 100, batchSizes: [100] },
  { total: 205, serverCap: 100, batchSizes: [100, 100, 5] },
  { total: 3, serverCap: 2, batchSizes: [2, 1] },
])('expires $total rows with two PostgREST requests per batch (server cap $serverCap)', async ({ total, serverCap, batchSizes }) => {
  vi.stubEnv('HUB_CRON_SECRET', 'cron-secret');
  const expiryRequests: { method: string; params: URLSearchParams; body: unknown }[] = [];
  const ids = Array.from({ length: total }, (_, i) => `charge-${i}`);
  const pending = new Set(ids);
  vi.mocked(getServiceClient).mockReturnValue(createClient('https://db.test', 'test-key', {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      fetch: async (input, init) => {
        const params = new URL(String(input)).searchParams;
        if (params.get('status') !== 'eq.pending') return Response.json([]);
        const method = init?.method ?? 'GET';
        expiryRequests.push({ method, params, body: init?.body ? JSON.parse(String(init.body)) : null });
        if (method === 'GET') {
          const limit = Math.min(serverCap, Number(params.get('limit')));
          return Response.json([...pending].slice(0, limit).map(id => ({ id })));
        }
        const selected = (params.get('id') ?? '').slice(4, -1).split(',');
        return Response.json(selected.filter(id => pending.delete(id)).map(id => ({ id })));
      },
    },
  }));

  const response = await POST(new NextRequest('https://api.test/api/internal/hub-tick', {
    method: 'POST', headers: { 'x-hub-cron-secret': 'cron-secret' },
  }));

  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ expired: total });
  expect(expiryRequests).toHaveLength(2 * batchSizes.length + 1);
  let offset = 0;
  for (const [index, size] of batchSizes.entries()) {
    const [read, write] = expiryRequests.slice(2 * index, 2 * index + 2);
    expect(read.method).toBe('GET');
    expect(read.params.get('select')).toBe('id');
    expect(read.params.get('limit')).toBe('100');
    expect(read.params.get('order')).toBe('expires_at.asc,id.asc');
    expect(write.method).toBe('PATCH');
    expect(write.params.get('select')).toBe('id');
    expect(write.params.get('id')).toBe(`in.(${ids.slice(offset, offset + size).join(',')})`);
    expect(read.params.get('expires_at')).toMatch(/^lt\./);
    expect(write.params.get('expires_at')).toBe(read.params.get('expires_at'));
    expect(write.body).toEqual({ status: 'expired', last_error: null, updated_at: expect.any(String) });
    offset += size;
  }
  expect(expiryRequests.at(-1)).toEqual(expiryRequests[0]);
});
