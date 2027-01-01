import { beforeAll } from 'vitest'
import { tenantDatabase, uuid } from '../database'
let fixture: Awaited<ReturnType<typeof tenantDatabase>>
beforeAll(async () => { fixture = await tenantDatabase() }, 30000)
import { transactions, payment_connections } from '@/db/schema'
import { describe, expect, it, vi } from 'vitest';
import { synchronizeHint, type HintSyncDependencies } from '@/lib/payments/hintSync';
import { MercadoPagoConnector } from '@/lib/payments/connectors/mercadopago';
import { randomBytes } from 'node:crypto';
import { encryptSecret } from '@/lib/payments/secretBox';
process.env.PAYMENTS_ENCRYPTION_KEY = randomBytes(32).toString('base64');
async function setup(appearsAt?:number, fail?:Error, active=true) {
 let syncCalls=0, pushed=0, mpCalls=0
 const logs:Record<string,unknown>[]=[]
 const { store: db, queries } = fixture
 await fixture.db.delete(transactions)
 await fixture.db.insert(transactions).values({ id: 'hint', business_id: uuid(1), provider_status: 'PENDING', amount: 100, type: 'income' })
 await fixture.db.update(payment_connections).set({ status: active ? 'CONNECTED' : 'DISCONNECTED', provider_account_id: 'acct', webhook_secret_encrypted: null, credentials_encrypted: encryptSecret(JSON.stringify({access_token:'mock'})) })
 queries.length = 0
 const mp=new MercadoPagoConnector(vi.fn(async()=>{mpCalls++;if(fail)throw fail;return new Response(JSON.stringify({results:[{id:'real',status:'approved',transaction_amount:100,date_approved:new Date().toISOString(),payment_type_id:'bank_transfer',collector_id:'acct'}]}),{status:200});}) as typeof fetch);
  const deps:HintSyncDependencies={db,getConnector:()=>mp,ingest:async()=>{syncCalls++;if(fail)throw fail;if(syncCalls===appearsAt)await fixture.db.update(transactions).set({provider_status:'CONFIRMED'});return 'processed';},sendPush:async()=>{pushed++;},sleep:async()=>{},logger:(_e,f)=>logs.push(f),oauth:null};
 return {deps,values:async()=>({state:(await fixture.db.select().from(transactions))[0].provider_status,syncCalls,pushed,
 conditionalUpdates:queries.filter(q=>q.text.startsWith('update "transactions"') && q.text.includes('where')).length,mpCalls,
 connectionQueries:queries.filter(q=>q.text.includes('from "payment_connections"')).length,logs})};
}
describe('synchronizeHint',()=>{
 it('confirms on the second attempt',async()=>{const h=await setup(2);await synchronizeHint(uuid(1),null,'hint',h.deps);expect((await h.values()).state).toBe('CONFIRMED');expect((await h.values()).pushed).toBe(1);expect((await h.values()).conditionalUpdates).toBe(0);});
 it('remains pending after retries, no confirmation push/error',async()=>{const h=await setup();await synchronizeHint(uuid(1),null,'hint',h.deps);expect((await h.values()).state).toBe('PENDING');expect((await h.values()).pushed).toBe(0);expect((await h.values()).logs.some(x=>x.outcome==='error')).toBe(false);});
 it('handles no active connection',async()=>{const h=await setup(undefined,undefined,false);await synchronizeHint(uuid(1),null,'hint',h.deps);expect((await h.values()).connectionQueries).toBe(1);expect((await h.values()).mpCalls).toBe(0);expect((await h.values()).syncCalls).toBe(0);});
 it('coalesces concurrent requests',async()=>{const h=await setup(1);await Promise.all([synchronizeHint(uuid(1),null,'hint',h.deps),synchronizeHint(uuid(1),null,'other',h.deps)]);expect((await h.values()).syncCalls).toBe(1);expect((await h.values()).pushed).toBe(1);});
 it('logs actual MP error',async()=>{const h=await setup(undefined,new Error('MP simulated outage'));await synchronizeHint(uuid(1),null,'hint',h.deps);expect((await h.values()).logs.some(x=>x.cause==='MP simulated outage')).toBe(true);});
});
