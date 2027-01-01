import { beforeAll } from 'vitest'
import { tenantDatabase, uuid } from '../database'
let fixture: Awaited<ReturnType<typeof tenantDatabase>>
beforeAll(async () => { fixture = await tenantDatabase() }, 30000)
import { audit_logs, client_apps } from '@/db/schema'
import { eq } from 'drizzle-orm'
const saved = async () => (await fixture.db.select().from(client_apps).where(eq(client_apps.id, uuid(5))))[0]
const audits = () => fixture.db.select().from(audit_logs)
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { loadClientApp, verifyFirebaseIdToken } = vi.hoisted(() => ({ loadClientApp: vi.fn(), verifyFirebaseIdToken: vi.fn() }));
vi.mock('@/lib/server/clientApps', () => ({ loadClientApp, originAllowedForAnyApp: vi.fn() }));
vi.mock('@/lib/server/firebaseIdToken', () => ({ verifyFirebaseIdToken }));
vi.mock('@/lib/server/session', () => ({ getServiceClient: () => fixture.store }));

import { PATCH } from '@/app/api/v1/browser/config/route';

const app = { id: uuid(5), slug: 'huellitas', active: true, connection_id: uuid(4), firebase_project_id: 'p', owner_emails: ['owner@example.com'], allowed_origins: ['https://huellitas.test'], business_id: uuid(1), deposit_default: 5 };
const req = (deposit: unknown, origin = 'https://huellitas.test') => new NextRequest('https://payalert.test/api/v1/browser/config', { method: 'PATCH', headers: { origin, authorization: 'Bearer tok', 'content-type': 'application/json' }, body: JSON.stringify({ app: 'huellitas', deposit }) });

beforeEach(async () => { vi.clearAllMocks(); await fixture.db.delete(audit_logs); fixture.queries.length = 0; loadClientApp.mockResolvedValue(app); verifyFirebaseIdToken.mockResolvedValue({ ok: true, uid: 'u', email: 'owner@example.com' }); });

describe('browser deposit update', () => {
  it('401 con token inválido', async () => { verifyFirebaseIdToken.mockResolvedValue({ ok: false, reason: 'malformed' }); expect((await PATCH(req(10))).status).toBe(401); expect(fixture.queries.some(q => q.text.startsWith('update'))).toBe(false); });
  it('403 si no es la dueña', async () => { verifyFirebaseIdToken.mockResolvedValue({ ok: true, uid: 'x', email: 'otra@example.com' }); const r = await PATCH(req(10)); expect(r.status).toBe(403); expect(await r.json()).toMatchObject({ code: 'not_owner' }); expect(fixture.queries.some(q => q.text.startsWith('update'))).toBe(false); });
  it('403 con origen no permitido', async () => { expect((await PATCH(req(10, 'https://evil.test'))).status).toBe(403); expect(verifyFirebaseIdToken).not.toHaveBeenCalled(); });
  it('400 con monto inválido', async () => { for (const d of [0, 1.5, '10', 1_000_001]) { const r = await PATCH(req(d)); expect(r.status).toBe(400); expect(await r.json()).toMatchObject({ code: 'invalid_deposit' }); } expect(fixture.queries.some(q => q.text.startsWith('update'))).toBe(false); });
  it('200 actualiza y anota en bitácora', async () => { const r = await PATCH(req(5000)); expect(r.status).toBe(200); expect(await r.json()).toEqual({ deposit: 5000 }); expect(await saved()).toMatchObject({ deposit_default: 5000 }); expect(await audits()).toContainEqual(expect.objectContaining({ action: 'browser_deposit_update', new_data: expect.objectContaining({ old_deposit: 5, new_deposit: 5000 }) })); });
});
