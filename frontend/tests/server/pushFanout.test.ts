import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ tables: {} as Record<string, ReturnType<typeof query>>, send: vi.fn(), fetch: vi.fn<(url: string, init: { body: string }) => Promise<{ ok: boolean; json: () => Promise<unknown> }>>(), log: vi.fn() }));
vi.mock('web-push', () => ({ default: { setVapidDetails: vi.fn(), sendNotification: mocks.send } }));
vi.mock('@/lib/server/session', () => ({ getServiceClient: () => ({ from: (name: string) => mocks.tables[name] }) }));
vi.mock('@/lib/server/structuredLog', () => ({ logStructured: mocks.log }));
import { sendPushToBusiness } from '@/lib/server/push';
type PushQuery = {
  [K in 'select' | 'eq' | 'in' | 'is' | 'update']: ReturnType<typeof vi.fn<() => PushQuery>>;
} & { then: (resolve: (result: { data: unknown[]; error: null }) => unknown) => Promise<unknown> };
function query(data: unknown[]): PushQuery {
  const q: PushQuery = { select: vi.fn(() => q), eq: vi.fn(() => q), in: vi.fn(() => q), is: vi.fn(() => q), update: vi.fn(() => q), then: (resolve) => Promise.resolve({ data, error: null }).then(resolve) };
  return q;
}
const users=[{id:'u1',role:'owner',assigned_store_id:null}];
function setup(pref=true, tokens=[{id:'t1',expo_push_token:'ExponentPushToken[private]' }]) { mocks.tables.users=query(users); mocks.tables.user_notification_preferences=query(pref?[{user_id:'u1',push_enabled:true}]:[{user_id:'u1',push_enabled:false}]); mocks.tables.push_subscriptions=query([{endpoint:'https://push.test/endpoint',p256dh:'p',auth:'a'}]); mocks.tables.device_push_tokens=query(tokens); }
beforeEach(()=>{vi.clearAllMocks(); process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY='public'; process.env.VAPID_PRIVATE_KEY='private'; mocks.send.mockResolvedValue(undefined); mocks.fetch.mockReset().mockResolvedValue({ok:true,json:async()=>({data:[{status:'ok'}]})}); vi.stubGlobal('fetch',mocks.fetch); setup();});
describe('push fanout',()=>{
 it('sends generic content to web and Expo without sensitive fields',async()=>{ const result=await sendPushToBusiness({businessId:'b1'},{title:'Nuevo pago recibido',body:'Hay una novedad',data:{eventId:'opaque-1'}}); expect(result).toEqual({sent:2,failed:0,total:2}); expect(mocks.send).toHaveBeenCalledOnce(); expect(JSON.parse(mocks.fetch.mock.calls[0][1].body)[0]).toMatchObject({title:'Nuevo pago recibido',body:'Hay una novedad',data:{eventId:'opaque-1'}}); expect(JSON.stringify(mocks.fetch.mock.calls)).not.toMatch(/amount|payer|email|bank/i); });
 it('does not deliver when push preference is disabled',async()=>{setup(false); await sendPushToBusiness({businessId:'b1'},{title:'T',body:'B'}); expect(mocks.send).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();});
 it('revokes Expo token on DeviceNotRegistered',async()=>{mocks.fetch.mockResolvedValue({ok:true,json:async()=>({data:[{status:'error',details:{error:'DeviceNotRegistered'}}]})}); await sendPushToBusiness({businessId:'b1'},{title:'T',body:'B'}); expect(mocks.tables.device_push_tokens.update).toHaveBeenCalledWith(expect.objectContaining({revoked_at:expect.any(String)}));});
 it('sends Expo messages in batches no larger than 100',async()=>{ const tokens=Array.from({length:201},(_,i)=>({id:String(i),expo_push_token:`ExponentPushToken[${i}]} `})); setup(true,tokens); mocks.fetch.mockImplementation(async(_url,init)=>({ok:true,json:async()=>({data:(JSON.parse(init.body) as unknown[]).map(()=>({status:'ok'}))})})); const result=await sendPushToBusiness({businessId:'b1'},{title:'T',body:'B'}); expect(mocks.fetch).toHaveBeenCalledTimes(3); expect(mocks.fetch.mock.calls.map(([, init])=>(JSON.parse(init.body) as unknown[]).length)).toEqual([100,100,1]); expect(result.total).toBe(202);});
});
