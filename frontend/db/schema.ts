import { sql } from 'drizzle-orm'
import { pgTable, uuid, text, boolean, integer, jsonb, numeric, customType, primaryKey, foreignKey, unique, check, index, uniqueIndex, type PgTableExtraConfigValue } from 'drizzle-orm/pg-core'

const instant = customType<{ data: string; driverData: string | Date }>({
  dataType: () => 'timestamptz',
  fromDriver: value => new Date(value).toISOString(),
})

export const webhook_events = pgTable('webhook_events', {
  id: uuid().notNull(),
  provider: text().notNull(),
  connection_id: uuid().notNull(),
  dedupe_key: text().notNull(),
  payload: jsonb().notNull(),
  status: text().default(sql`'PENDING'::text`).notNull(),
  attempts: integer().default(sql`0`).notNull(),
  next_attempt_at: instant().default(sql`now()`).notNull(),
  locked_at: instant(),
  last_error_code: text(),
  created_at: instant().default(sql`now()`).notNull(),
  updated_at: instant().default(sql`now()`).notNull(),
}, t => [
  check('webhook_events_attempts_check', sql`((attempts >= 0))`),
  check('webhook_events_status_check', sql`((status = ANY (ARRAY['PENDING'::text, 'PROCESSING'::text, 'DONE'::text, 'FAILED'::text, 'DEAD'::text])))`),
  primaryKey({ name: 'webhook_events_pkey', columns: [t.id] }),
  unique('webhook_events_provider_dedupe_key_key').on(t.provider, t.dedupe_key),
  index('webhook_events_status_next_attempt_idx').on(t.status, t.next_attempt_at),
])

export const audit_logs = pgTable('audit_logs', {
  id: uuid().default(sql`gen_random_uuid()`).notNull(),
  user_id: uuid(),
  business_id: uuid(),
  action: text().notNull(),
  entity_type: text().notNull(),
  entity_id: uuid(),
  old_data: jsonb(),
  new_data: jsonb(),
  ip_address: text(),
  user_agent: text(),
  created_at: instant().default(sql`timezone('utc'::text, now())`).notNull(),
}, t => [
  primaryKey({ name: 'audit_logs_pkey', columns: [t.id] }),
  index('audit_logs_browser_connect_latest_idx').on(t.entity_id, t.created_at.desc(), t.id.desc()).where(sql`(action = 'browser_connect_link'::text)`),
  index('audit_logs_tenant_created_idx').on(t.business_id, t.created_at.desc()),
  index('idx_audit_logs_business_id').on(t.business_id),
  index('idx_audit_logs_created_at').on(t.created_at.desc()),
  index('idx_audit_logs_entity').on(t.entity_type, t.entity_id),
  index('idx_audit_logs_user_id').on(t.user_id),
  foreignKey({ name: 'audit_logs_business_id_fkey', columns: [t.business_id], foreignColumns: [businesses.id] }).onDelete('cascade'),
  foreignKey({ name: 'audit_logs_user_id_fkey', columns: [t.user_id], foreignColumns: [users.id] }).onDelete('set null'),
])

export const businesses = pgTable('businesses', {
  id: uuid().default(sql`gen_random_uuid()`).notNull(),
  name: text().notNull(),
  settings: jsonb().default(sql`'{}'::jsonb`),
  created_at: instant().default(sql`timezone('utc'::text, now())`).notNull(),
  updated_at: instant().default(sql`timezone('utc'::text, now())`).notNull(),
}, t => [
  primaryKey({ name: 'businesses_pkey', columns: [t.id] }),
])

export const client_apps = pgTable('client_apps', {
  id: uuid().default(sql`gen_random_uuid()`).notNull(),
  slug: text().notNull(),
  business_id: uuid().notNull(),
  api_key_hash: text().notNull(),
  allowed_origins: text().array().default(sql`'{}'::text[]`).notNull(),
  connection_id: uuid(),
  firebase_project_id: text(),
  firebase_sa_encrypted: text(),
  admin_emails: text().array().default(sql`'{}'::text[]`).notNull(),
  deposit_default: integer().default(sql`5000`).notNull(),
  active: boolean().default(sql`true`).notNull(),
  created_at: instant().default(sql`now()`).notNull(),
  updated_at: instant().default(sql`now()`).notNull(),
  item_title: text(),
  connect_return_url: text(),
  fee_type: text({ enum: ['fixed', 'percent'] }).default(sql`'fixed'::text`).notNull(),
  fee_value: numeric({ precision: 12, scale: 2, mode: 'number' }).default(sql`1`).notNull(),
  owner_emails: text().array().default(sql`'{}'::text[]`).notNull(),
}, t => [
  check('client_apps_deposit_default_check', sql`(((deposit_default >= 1) AND (deposit_default <= 1000000)))`),
  check('client_apps_fee_type_check', sql`((fee_type = ANY (ARRAY['fixed'::text, 'percent'::text])))`),
  check('client_apps_fee_value_check', sql`((fee_value >= (0)::numeric))`),
  primaryKey({ name: 'client_apps_pkey', columns: [t.id] }),
  unique('client_apps_slug_key').on(t.slug),
  foreignKey({ name: 'client_apps_business_id_fkey', columns: [t.business_id], foreignColumns: [businesses.id] }).onDelete('cascade'),
  foreignKey({ name: 'client_apps_connection_business_fkey', columns: [t.connection_id, t.business_id], foreignColumns: [payment_connections.id, payment_connections.business_id] }),
])

export const connect_invites = pgTable('connect_invites', {
  id: uuid().default(sql`gen_random_uuid()`).notNull(),
  client_app_id: uuid().notNull(),
  token_hash: text().notNull(),
  expires_at: instant().notNull(),
  used_at: instant(),
  created_at: instant().default(sql`now()`).notNull(),
}, t => [
  primaryKey({ name: 'connect_invites_pkey', columns: [t.id] }),
  unique('connect_invites_token_hash_key').on(t.token_hash),
  foreignKey({ name: 'connect_invites_client_app_id_fkey', columns: [t.client_app_id], foreignColumns: [client_apps.id] }).onDelete('cascade'),
])

export const device_push_tokens = pgTable('device_push_tokens', {
  id: uuid().default(sql`gen_random_uuid()`).notNull(),
  business_id: uuid().notNull(),
  user_id: uuid().notNull(),
  platform: text().notNull(),
  expo_push_token: text().notNull(),
  device_label: text(),
  created_at: instant().default(sql`now()`).notNull(),
  last_seen_at: instant().default(sql`now()`).notNull(),
  revoked_at: instant(),
}, t => [
  check('device_push_tokens_platform_check', sql`((platform = ANY (ARRAY['ios'::text, 'android'::text])))`),
  unique('device_push_tokens_expo_push_token_key').on(t.expo_push_token),
  primaryKey({ name: 'device_push_tokens_pkey', columns: [t.id] }),
  index('device_push_tokens_business_idx').on(t.business_id).where(sql`(revoked_at IS NULL)`),
  index('device_push_tokens_user_business_idx').on(t.user_id, t.business_id).where(sql`(revoked_at IS NULL)`),
  foreignKey({ name: 'device_push_tokens_business_id_fkey', columns: [t.business_id], foreignColumns: [businesses.id] }).onDelete('cascade'),
  foreignKey({ name: 'device_push_tokens_user_id_fkey', columns: [t.user_id], foreignColumns: [users.id] }).onDelete('cascade'),
])

export const expected_payments = pgTable('expected_payments', {
  id: uuid().default(sql`gen_random_uuid()`).notNull(),
  business_id: uuid().notNull(),
  store_id: uuid(),
  created_by: uuid(),
  amount: numeric({ precision: 12, scale: 2, mode: 'number' }).notNull(),
  currency: text().default(sql`'ARS'::text`).notNull(),
  reference: text(),
  status: text().default(sql`'WAITING'::text`).notNull(),
  expires_at: instant().notNull(),
  provider: text(),
  connection_id: uuid(),
  provider_order_id: text(),
  checkout_url: text(),
  matched_transaction_id: text(),
  match_score: integer(),
  match_candidates: jsonb().default(sql`'[]'::jsonb`),
  matched_at: instant(),
  created_at: instant().default(sql`timezone('utc'::text, now())`).notNull(),
  updated_at: instant().default(sql`timezone('utc'::text, now())`).notNull(),
}, (t): PgTableExtraConfigValue[] => [
  check('expected_payments_amount_check', sql`((amount > (0)::numeric))`),
  check('expected_payments_provider_check', sql`(((provider IS NULL) OR (provider = ANY (ARRAY['mercado_pago'::text, 'uala'::text, 'mock'::text]))))`),
  check('expected_payments_status_check', sql`((status = ANY (ARRAY['WAITING'::text, 'MATCHED'::text, 'EXPIRED'::text, 'MANUAL_REVIEW'::text, 'CANCELLED'::text])))`),
  primaryKey({ name: 'expected_payments_pkey', columns: [t.id] }),
  index('idx_expected_payments_open').on(t.business_id, t.status, t.expires_at),
  index('idx_expected_payments_waiting_business_id').on(t.business_id, t.id).where(sql`(status = 'WAITING'::text)`),
  uniqueIndex('uq_expected_payments_matched_tx').on(t.matched_transaction_id).where(sql`(matched_transaction_id IS NOT NULL)`),
  uniqueIndex('uq_expected_payments_provider_order').on(t.provider, t.provider_order_id),
  foreignKey({ name: 'expected_payments_business_id_fkey', columns: [t.business_id], foreignColumns: [businesses.id] }).onDelete('cascade'),
  foreignKey({ name: 'expected_payments_connection_id_fkey', columns: [t.connection_id], foreignColumns: [payment_connections.id] }).onDelete('set null'),
  foreignKey({ name: 'expected_payments_created_by_fkey', columns: [t.created_by], foreignColumns: [users.id] }).onDelete('set null'),
  foreignKey({ name: 'expected_payments_matched_transaction_id_fkey', columns: [t.matched_transaction_id], foreignColumns: [transactions.id] }).onDelete('set null'),
  foreignKey({ name: 'expected_payments_store_id_fkey', columns: [t.store_id], foreignColumns: [stores.id] }).onDelete('set null'),
])

export const hub_charges = pgTable('hub_charges', {
  id: uuid().default(sql`gen_random_uuid()`).notNull(),
  client_app_id: uuid().notNull(),
  booking_id: text().notNull(),
  external_reference: text().notNull(),
  amount: integer().notNull(),
  currency: text().default(sql`'ARS'::text`).notNull(),
  preference_id: text(),
  payment_id: text(),
  status: text().default(sql`'pending'::text`).notNull(),
  expires_at: instant().notNull(),
  idempotency_key: text().notNull(),
  firestore_synced: boolean().default(sql`false`).notNull(),
  last_error: text(),
  created_at: instant().default(sql`now()`).notNull(),
  updated_at: instant().default(sql`now()`).notNull(),
  init_point: text(),
  payer_ref: text(),
  booking_status: text(),
  return_url: text(),
  fee_amount: numeric({ precision: 12, scale: 2, mode: 'number' }),
}, t => [
  check('hub_charges_amount_check', sql`(((amount >= 1) AND (amount <= 1000000)))`),
  check('hub_charges_status_check', sql`((status = ANY (ARRAY['creating'::text, 'pending'::text, 'approved'::text, 'rejected'::text, 'expired'::text, 'refunding'::text, 'refunded'::text, 'needs_refund'::text])))`),
  unique('hub_charges_client_app_id_booking_id_key').on(t.client_app_id, t.booking_id),
  unique('hub_charges_external_reference_key').on(t.external_reference),
  unique('hub_charges_idempotency_key_key').on(t.idempotency_key),
  primaryKey({ name: 'hub_charges_pkey', columns: [t.id] }),
  index('hub_charges_firestore_retry').on(t.updated_at).where(sql`(firestore_synced = false)`),
  index('hub_charges_pending_expiry').on(t.expires_at).where(sql`(status = 'pending'::text)`),
  foreignKey({ name: 'hub_charges_client_app_id_fkey', columns: [t.client_app_id], foreignColumns: [client_apps.id] }).onDelete('cascade'),
])

export const mp_oauth_states = pgTable('mp_oauth_states', {
  state_hash: text().notNull(),
  business_id: uuid().notNull(),
  user_id: uuid(),
  nonce_hash: text().notNull(),
  expires_at: instant().notNull(),
  consumed_at: instant(),
  created_at: instant().default(sql`now()`).notNull(),
  invite_id: uuid(),
}, t => [
  primaryKey({ name: 'mp_oauth_states_pkey', columns: [t.state_hash] }),
  index('mp_oauth_states_expiry_idx').on(t.expires_at),
  foreignKey({ name: 'mp_oauth_states_business_id_fkey', columns: [t.business_id], foreignColumns: [businesses.id] }).onDelete('cascade'),
  foreignKey({ name: 'mp_oauth_states_invite_id_fkey', columns: [t.invite_id], foreignColumns: [connect_invites.id] }).onDelete('cascade'),
  foreignKey({ name: 'mp_oauth_states_user_id_fkey', columns: [t.user_id], foreignColumns: [users.id] }).onDelete('cascade'),
])

export const payment_connections = pgTable('payment_connections', {
  id: uuid().default(sql`gen_random_uuid()`).notNull(),
  business_id: uuid().notNull(),
  store_id: uuid(),
  provider: text({ enum: ['mercado_pago', 'uala', 'mock'] }).notNull(),
  provider_account_id: text(),
  label: text(),
  status: text().default(sql`'CONNECTED'::text`).notNull(),
  credentials_encrypted: text().notNull(),
  webhook_secret_encrypted: text(),
  last_sync_at: instant(),
  last_error: text(),
  created_by: uuid(),
  created_at: instant().default(sql`timezone('utc'::text, now())`).notNull(),
  updated_at: instant().default(sql`timezone('utc'::text, now())`).notNull(),
  last_sync_source: text(),
}, t => [
  check('payment_connections_credentials_encrypted_check', sql`((credentials_encrypted ~ '^enc:v[12]:'::text))`),
  check('payment_connections_provider_check', sql`((provider = ANY (ARRAY['mercado_pago'::text, 'uala'::text, 'mock'::text])))`),
  check('payment_connections_status_check', sql`((status = ANY (ARRAY['CONNECTED'::text, 'DEGRADED'::text, 'REAUTH_REQUIRED'::text, 'DISCONNECTED'::text, 'ERROR'::text])))`),
  check('payment_connections_webhook_secret_encrypted_check', sql`(((webhook_secret_encrypted IS NULL) OR (webhook_secret_encrypted ~ '^enc:v[12]:'::text)))`),
  unique('payment_connections_id_business_id_key').on(t.id, t.business_id),
  primaryKey({ name: 'payment_connections_pkey', columns: [t.id] }),
  index('idx_payment_connections_business').on(t.business_id, t.provider),
  uniqueIndex('uq_payment_connections_provider_account').on(t.provider, t.provider_account_id).where(sql`((provider_account_id IS NOT NULL) AND (status <> 'DISCONNECTED'::text))`),
  foreignKey({ name: 'payment_connections_business_id_fkey', columns: [t.business_id], foreignColumns: [businesses.id] }).onDelete('cascade'),
  foreignKey({ name: 'payment_connections_created_by_fkey', columns: [t.created_by], foreignColumns: [users.id] }).onDelete('set null'),
  foreignKey({ name: 'payment_connections_store_id_fkey', columns: [t.store_id], foreignColumns: [stores.id] }).onDelete('set null'),
])

export const payment_tokens = pgTable('payment_tokens', {
  id: uuid().default(sql`gen_random_uuid()`).notNull(),
  business_id: uuid().notNull(),
  provider: text().notNull(),
  token_type: text().default(sql`'access'::text`).notNull(),
  token_value: text().notNull(),
  store_id: uuid(),
  metadata: jsonb().default(sql`'{}'::jsonb`),
  webhook_secret: text(),
  is_active: boolean().default(sql`true`),
  expires_at: instant(),
  created_at: instant().default(sql`timezone('utc'::text, now())`).notNull(),
  updated_at: instant().default(sql`timezone('utc'::text, now())`).notNull(),
}, t => [
  check('payment_tokens_provider_check', sql`((provider = ANY (ARRAY['mercado_pago'::text, 'uala'::text])))`),
  primaryKey({ name: 'payment_tokens_pkey', columns: [t.id] }),
  index('idx_payment_tokens_business_provider').on(t.business_id, t.provider),
  foreignKey({ name: 'payment_tokens_business_id_fkey', columns: [t.business_id], foreignColumns: [businesses.id] }).onDelete('cascade'),
  foreignKey({ name: 'payment_tokens_store_id_fkey', columns: [t.store_id], foreignColumns: [stores.id] }).onDelete('set null'),
])

export const payments = pgTable('payments', {
  id: uuid().default(sql`gen_random_uuid()`).notNull(),
  business_id: uuid().notNull(),
  store_id: uuid(),
  provider: text().notNull(),
  external_id: text(),
  amount: numeric({ precision: 10, scale: 2, mode: 'number' }).notNull(),
  currency: text().default(sql`'ARS'::text`),
  status: text().notNull(),
  description: text(),
  metadata: jsonb().default(sql`'{}'::jsonb`),
  created_at: instant().default(sql`timezone('utc'::text, now())`).notNull(),
  updated_at: instant().default(sql`timezone('utc'::text, now())`).notNull(),
}, t => [
  primaryKey({ name: 'payments_pkey', columns: [t.id] }),
  index('idx_payments_created_at').on(t.created_at),
  index('idx_payments_store_status').on(t.store_id, t.status),
  foreignKey({ name: 'payments_business_id_fkey', columns: [t.business_id], foreignColumns: [businesses.id] }).onDelete('cascade'),
  foreignKey({ name: 'payments_store_id_fkey', columns: [t.store_id], foreignColumns: [stores.id] }).onDelete('set null'),
])

export const push_subscriptions = pgTable('push_subscriptions', {
  id: uuid().default(sql`gen_random_uuid()`).notNull(),
  endpoint: text().notNull(),
  p256dh: text().notNull(),
  auth: text().notNull(),
  user_id: uuid(),
  created_at: instant().default(sql`timezone('utc'::text, now())`).notNull(),
  updated_at: instant().default(sql`timezone('utc'::text, now())`).notNull(),
}, t => [
  unique('push_subscriptions_endpoint_key').on(t.endpoint),
  primaryKey({ name: 'push_subscriptions_pkey', columns: [t.id] }),
  index('idx_push_subscriptions_user_id').on(t.user_id),
  foreignKey({ name: 'push_subscriptions_user_id_fkey', columns: [t.user_id], foreignColumns: [users.id] }).onDelete('cascade'),
])

export const rate_limit_counters = pgTable('rate_limit_counters', {
  p_key: text().notNull(),
  window_started_at: instant().notNull(),
  request_count: integer().notNull(),
}, t => [
  check('rate_limit_counters_request_count_check', sql`((request_count >= 1))`),
  primaryKey({ name: 'rate_limit_counters_pkey', columns: [t.p_key, t.window_started_at] }),
  index('rate_limit_counters_window_started_at_idx').on(t.window_started_at),
])

export const stores = pgTable('stores', {
  id: uuid().default(sql`gen_random_uuid()`).notNull(),
  business_id: uuid().notNull(),
  name: text().notNull(),
  address: text(),
  phone: text(),
  is_active: boolean().default(sql`true`),
  created_at: instant().default(sql`timezone('utc'::text, now())`).notNull(),
  updated_at: instant().default(sql`timezone('utc'::text, now())`).notNull(),
}, t => [
  primaryKey({ name: 'stores_pkey', columns: [t.id] }),
  index('idx_stores_business_active').on(t.business_id, t.is_active),
  foreignKey({ name: 'stores_business_id_fkey', columns: [t.business_id], foreignColumns: [businesses.id] }).onDelete('cascade'),
])

export const transactions = pgTable('transactions', {
  id: text().notNull(),
  business_id: uuid().notNull(),
  store_id: uuid(),
  type: text().notNull(),
  amount: numeric({ precision: 10, scale: 2, mode: 'number' }).notNull(),
  description: text(),
  category: text(),
  status: text().default(sql`'completed'::text`),
  provider: text(),
  external_id: text(),
  metadata: jsonb().default(sql`'{}'::jsonb`),
  created_at: instant().default(sql`timezone('utc'::text, now())`).notNull(),
  updated_at: instant().default(sql`timezone('utc'::text, now())`).notNull(),
  currency: text().default(sql`'ARS'::text`),
  occurred_at: instant(),
  provider_status: text(),
  connection_id: uuid(),
  expected_payment_id: uuid(),
}, t => [
  check('transactions_type_check', sql`((type = ANY (ARRAY['income'::text, 'expense'::text])))`),
  primaryKey({ name: 'transactions_pkey', columns: [t.id] }),
  index('idx_transactions_business_store_date').on(t.business_id, t.store_id, t.created_at.desc()),
  index('idx_transactions_business_type_date').on(t.business_id, t.type, t.created_at.desc()),
  index('idx_transactions_latest').on(t.business_id, t.created_at.desc(), t.id),
  index('idx_transactions_type_business').on(t.type, t.business_id).where(sql`(type = ANY (ARRAY['income'::text, 'expense'::text]))`),
  uniqueIndex('transactions_expected_payment_id_unique').on(t.expected_payment_id).where(sql`(expected_payment_id IS NOT NULL)`),
  uniqueIndex('uq_transactions_provider_external').on(t.provider, t.external_id),
  foreignKey({ name: 'transactions_business_id_fkey', columns: [t.business_id], foreignColumns: [businesses.id] }).onDelete('cascade'),
  foreignKey({ name: 'transactions_connection_id_fkey', columns: [t.connection_id], foreignColumns: [payment_connections.id] }).onDelete('set null'),
  foreignKey({ name: 'transactions_expected_payment_id_fkey', columns: [t.expected_payment_id], foreignColumns: [expected_payments.id] }).onDelete('set null'),
  foreignKey({ name: 'transactions_store_id_fkey', columns: [t.store_id], foreignColumns: [stores.id] }).onDelete('set null'),
])

export const user_notification_preferences = pgTable('user_notification_preferences', {
  user_id: uuid().notNull(),
  business_id: uuid().notNull(),
  push_enabled: boolean().default(sql`true`).notNull(),
  sound_enabled: boolean().default(sql`true`).notNull(),
  email_enabled: boolean().default(sql`false`).notNull(),
  updated_at: instant().default(sql`now()`).notNull(),
}, t => [
  primaryKey({ name: 'user_notification_preferences_pkey', columns: [t.user_id, t.business_id] }),
  foreignKey({ name: 'user_notification_preferences_business_id_fkey', columns: [t.business_id], foreignColumns: [businesses.id] }).onDelete('cascade'),
  foreignKey({ name: 'user_notification_preferences_user_id_fkey', columns: [t.user_id], foreignColumns: [users.id] }).onDelete('cascade'),
])

export const users = pgTable('users', {
  id: uuid().notNull(),
  business_id: uuid(),
  email: text().notNull(),
  role: text().notNull(),
  first_name: text(),
  last_name: text(),
  assigned_store_id: uuid(),
  created_at: instant().default(sql`timezone('utc'::text, now())`).notNull(),
  updated_at: instant().default(sql`timezone('utc'::text, now())`).notNull(),
}, t => [
  check('users_role_check', sql`((role = ANY (ARRAY['admin'::text, 'owner'::text, 'employee'::text])))`),
  unique('users_email_key').on(t.email),
  primaryKey({ name: 'users_pkey', columns: [t.id] }),
  index('idx_users_business_role').on(t.business_id, t.role),
  foreignKey({ name: 'fk_assigned_store', columns: [t.assigned_store_id], foreignColumns: [stores.id] }).onDelete('set null'),
  foreignKey({ name: 'users_business_id_fkey', columns: [t.business_id], foreignColumns: [businesses.id] }).onDelete('cascade'),
])

export const web_sso_identities = pgTable('web_sso_identities', {
  control_apps_user_id: text().notNull(),
  payalert_user_id: uuid().notNull(),
}, t => [
  check('web_sso_identities_control_apps_user_id_check', sql`(((char_length(control_apps_user_id) >= 1) AND (char_length(control_apps_user_id) <= 100)))`),
  unique('web_sso_identities_control_apps_user_id_payalert_user_id_key').on(t.control_apps_user_id, t.payalert_user_id),
  unique('web_sso_identities_payalert_user_id_key').on(t.payalert_user_id),
  primaryKey({ name: 'web_sso_identities_pkey', columns: [t.control_apps_user_id] }),
  foreignKey({ name: 'web_sso_identities_payalert_user_id_fkey', columns: [t.payalert_user_id], foreignColumns: [users.id] }).onDelete('cascade'),
])

export const web_sso_sessions = pgTable('web_sso_sessions', {
  channel: text('channel').notNull().default('web'),
  token_hash: text().notNull(),
  control_apps_user_id: text().notNull(),
  payalert_user_id: uuid().notNull(),
  remote_session_id: text().notNull(),
  expires_at: instant().notNull(),
}, t => [
  check('web_sso_sessions_channel_check', sql`channel IN ('web', 'mobile')`),
  check('web_sso_sessions_remote_session_id_check', sql`(((char_length(remote_session_id) >= 1) AND (char_length(remote_session_id) <= 100)))`),
  check('web_sso_sessions_token_hash_check', sql`((token_hash ~ '^[0-9a-f]{64}$'::text))`),
  primaryKey({ name: 'web_sso_sessions_pkey', columns: [t.token_hash] }),
  unique('web_sso_sessions_remote_session_id_key').on(t.remote_session_id),
  index('web_sso_sessions_expiration_idx').on(t.expires_at),
  index('web_sso_sessions_identity_idx').on(t.control_apps_user_id, t.payalert_user_id),
  foreignKey({ name: 'web_sso_sessions_control_apps_user_id_payalert_user_id_fkey', columns: [t.control_apps_user_id, t.payalert_user_id], foreignColumns: [web_sso_identities.control_apps_user_id, web_sso_identities.payalert_user_id] }).onDelete('cascade'),
])

export const webhook_logs = pgTable('webhook_logs', {
  id: uuid().default(sql`gen_random_uuid()`).notNull(),
  provider: text().notNull(),
  event_type: text(),
  payload: jsonb().notNull(),
  headers: jsonb(),
  status: text().default(sql`'received'::text`).notNull(),
  signature_valid: boolean(),
  signature_received: text(),
  signature_calculated: text(),
  error_message: text(),
  processing_time_ms: integer(),
  store_id: uuid(),
  transaction_id: text(),
  created_at: instant().default(sql`timezone('utc'::text, now())`).notNull(),
  processed_at: instant(),
  business_id: uuid(),
  external_id: text(),
}, t => [
  check('webhook_logs_provider_check', sql`((provider = ANY (ARRAY['mercado_pago'::text, 'uala'::text, 'mock'::text])))`),
  check('webhook_logs_status_check', sql`((status = ANY (ARRAY['received'::text, 'processing'::text, 'completed'::text, 'failed'::text, 'invalid'::text, 'unmatched'::text, 'ignored'::text])))`),
  primaryKey({ name: 'webhook_logs_pkey', columns: [t.id] }),
  index('idx_webhook_logs_business').on(t.business_id, t.created_at.desc()),
  index('idx_webhook_logs_created_at').on(t.created_at.desc()),
  index('idx_webhook_logs_provider').on(t.provider),
  index('idx_webhook_logs_status').on(t.status),
  foreignKey({ name: 'webhook_logs_business_id_fkey', columns: [t.business_id], foreignColumns: [businesses.id] }).onDelete('cascade'),
  foreignKey({ name: 'webhook_logs_store_id_fkey', columns: [t.store_id], foreignColumns: [stores.id] }).onDelete('set null'),
  foreignKey({ name: 'webhook_logs_transaction_id_fkey', columns: [t.transaction_id], foreignColumns: [transactions.id] }).onDelete('set null'),
])

