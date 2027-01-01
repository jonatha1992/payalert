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
const {loadClientApp,verifyFirebaseIdToken}=vi.hoisted(()=>({loadClientApp:vi.fn(),verifyFirebaseIdToken:vi.fn()}));
vi.mock('@/lib/server/clientApps',()=>({loadClientApp,originAllowedForAnyApp:vi.fn()}));
vi.mock('@/lib/server/firebaseIdToken',()=>({verifyFirebaseIdToken}));
vi.mock('@/lib/payments/secretBox',()=>({decryptSecret:vi.fn()}));
vi.mock('@/lib/server/session', () => ({ getServiceClient: () => fixture.store }));
import { GET,PATCH,POST } from '@/app/api/v1/browser/owner/route';
const app={id:uuid(5),slug:'app',connection_id:uuid(4),firebase_project_id:'p',owner_emails:['owner@example.com'],allowed_origins:['https://app.test'],business_id:uuid(1)};
const req=(method:string,body?:unknown,url='https://payalert.test/api/v1/browser/owner?app=app')=>new NextRequest(url,{method,headers:{origin:'https://app.test',authorization:'Bearer tok','content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
beforeEach(async () =>{vi.clearAllMocks();loadClientApp.mockResolvedValue(app);verifyFirebaseIdToken.mockResolvedValue({ok:true,uid:'u',email:'owner@example.com'});await fixture.db.delete(audit_logs); fixture.queries.length = 0;});
describe('browser owner endpoints',()=>{
 it('403 not_owner',async()=>{verifyFirebaseIdToken.mockResolvedValue({ok:true,uid:'u',email:'x@example.com'});expect((await GET(req('GET'))).status).toBe(403)});
 it('GET sin conexión',async()=>{loadClientApp.mockResolvedValue({...app,connection_id:null});const r=await GET(req('GET'));expect(await r.json()).toEqual({owners:['owner@example.com'],connection:null})});
 it('PATCH valida emails',async()=>{for(const owners of [[],['bad'],Array.from({length:11},(_,i)=>`a${i}@b.com`)])
      expect(((await PATCH(req('PATCH',{app:'app',owners})))).status).toBe(400)});
 it('PATCH cannot_remove_self',async()=>{const r=await PATCH(req('PATCH',{app:'app',owners:['other@example.com']}));expect(r.status).toBe(400);expect(await r.json()).toMatchObject({code:'cannot_remove_self'})});
 it('PATCH ok',async()=>{const r=await PATCH(req('PATCH',{app:'app',owners:[' OWNER@example.com ','other@example.com','other@example.com']}));expect(r.status).toBe(200);expect(await r.json()).toEqual({owners:['owner@example.com','other@example.com']});expect(await saved()).toMatchObject({owner_emails:['owner@example.com','other@example.com']});expect(await audits()).toContainEqual(expect.objectContaining({action:'browser_owners_update'}))});
 it('POST disconnect pone connection_id null',async()=>{const r=await POST(req('POST',{app:'app',action:'disconnect'}));expect(r.status).toBe(200);expect(await r.json()).toEqual({connected:false});expect(await saved()).toMatchObject({connection_id:null});expect(await audits()).toContainEqual(expect.objectContaining({action:'browser_disconnect'}))});
});
