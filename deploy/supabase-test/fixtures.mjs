export const credentials = Object.freeze({ email: 'owner@payalert.test', password: 'PayAlert-RF03-Ficticia-2026!' });
export const ownerId = '10000000-0000-4000-8000-000000000001';
export const controlAppsUserId = '20000000-0000-4000-8000-000000000001';
export const ssoClient = Object.freeze({ id: 'payalert-test', secret: 'payalert-test-client' });
export const businessId = '10000000-0000-4000-8000-000000000002';
const storeId = '10000000-0000-4000-8000-000000000003';
const chargeId = '10000000-0000-4000-8000-000000000004';
const transactionId = '10000000-0000-4000-8000-000000000005';
const reference = 'QA Tester Hub - cobro confirmado';
const amount = 1250;

export function seed(now) {
  const today = now.toISOString();
  return {
    users: [{ id: ownerId, email: credentials.email, full_name: 'Dueño de prueba', first_name: 'owner', last_name: 'de prueba', role: 'owner', business_id: businessId, assigned_store_id: null }],
    stores: [{ id: storeId, business_id: businessId, name: 'Sucursal de prueba' }],
    expected_payments: [{
      id: chargeId, business_id: businessId, store_id: storeId, amount, currency: 'ARS', reference,
      status: 'MATCHED', created_at: today, expires_at: new Date(now.getTime() + 900_000).toISOString(),
      provider: null, provider_order_id: null, checkout_url: null, matched_transaction_id: transactionId,
      match_score: 100, matched_at: today, match_candidates: [],
    }],
    transactions: [{
      id: transactionId, business_id: businessId, store_id: storeId, type: 'income', amount,
      description: reference, category: 'ventas', status: 'completed', created_at: today,
    }],
    payment_connections: [],
  };
}
