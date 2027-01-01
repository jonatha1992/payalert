import { beforeAll } from 'vitest'
import { tenantDatabase, uuid } from '../database'
let fixture: Awaited<ReturnType<typeof tenantDatabase>>
beforeAll(async () => { fixture = await tenantDatabase() }, 30000)
import { push_subscriptions, device_push_tokens, user_notification_preferences } from '@/db/schema'
import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ send: vi.fn(), fetch: vi.fn<(url: string, init: { body: string }) => Promise<{ ok: boolean; json: () => Promise<unknown> }>>(), log: vi.fn() }));
vi.mock('web-push', () => ({ default: { setVapidDetails: vi.fn(), sendNotification: mocks.send } }));
vi.mock('@/lib/server/session', () => ({ getServiceClient: () => fixture.store }));
vi.mock('@/lib/server/structuredLog', () => ({ logStructured: mocks.log }));
import { sendPushToBusiness } from '@/lib/server/push';
async function setup(pref=true, tokens=[{id:'t1',expo_push_token:'ExponentPushToken[private]' }]) {
  const { db } = fixture
  await db.delete(user_notification_preferences)
  await db.delete(device_push_tokens)
  await db.delete(push_subscriptions)
  await db.insert(user_notification_preferences).values({ user_id: uuid(3), business_id: uuid(1), push_enabled: pref })
  await db.insert(push_subscriptions).values({ endpoint:'https://push.test/endpoint',p256dh:'p',auth:'a',user_id: uuid(3) })
  await db.insert(device_push_tokens).values(tokens.map((token, i) => ({ ...token, id: uuid(i), user_id: uuid(3), business_id: uuid(1), platform: 'ios' })))
}
beforeEach(async()=>{vi.clearAllMocks(); process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY='public'; process.env.VAPID_PRIVATE_KEY='private'; mocks.send.mockResolvedValue(undefined); mocks.fetch.mockReset().mockResolvedValue({ok:true,json:async()=>({data:[{status:'ok'}]})}); vi.stubGlobal('fetch',mocks.fetch); await setup();});
describe('push fanout',()=>{
 it('sends generic content to web and Expo without sensitive fields',async()=>{ const result=await sendPushToBusiness({businessId:uuid(1)},{title:'Nuevo pago recibido',body:'Hay una novedad',data:{eventId:'opaque-1'}}); expect(result).toEqual({sent:2,failed:0,total:2}); expect(mocks.send).toHaveBeenCalledOnce(); expect(JSON.parse(mocks.fetch.mock.calls[0][1].body)[0]).toMatchObject({title:'Nuevo pago recibido',body:'Hay una novedad',data:{eventId:'opaque-1'}}); expect(JSON.stringify(mocks.fetch.mock.calls)).not.toMatch(/amount|payer|email|bank/i); });
 it('does not deliver when push preference is disabled',async()=>{await setup(false); await sendPushToBusiness({businessId:uuid(1)},{title:'T',body:'B'}); expect(mocks.send).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();});
 it('revokes Expo token on DeviceNotRegistered',async()=>{mocks.fetch.mockResolvedValue({ok:true,json:async()=>({data:[{status:'error',details:{error:'DeviceNotRegistered'}}]})}); await sendPushToBusiness({businessId:uuid(1)},{title:'T',body:'B'}); expect((await fixture.db.select().from(device_push_tokens))[0].revoked_at).toEqual(expect.any(String));});
 it('sends Expo messages in batches no larger than 100',async()=>{ const tokens=Array.from({length:201},(_,i)=>({id:String(i),expo_push_token:`ExponentPushToken[${i}]} `})); await setup(true,tokens); mocks.fetch.mockImplementation(async(_url,init)=>({ok:true,json:async()=>({data:(JSON.parse(init.body) as unknown[]).map(()=>({status:'ok'}))})})); const result=await sendPushToBusiness({businessId:uuid(1)},{title:'T',body:'B'}); expect(mocks.fetch).toHaveBeenCalledTimes(3); expect(mocks.fetch.mock.calls.map(([, init])=>(JSON.parse(init.body) as unknown[]).length)).toEqual([100,100,1]); expect(result.total).toBe(202);});
});
