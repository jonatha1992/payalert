CREATE TABLE public.webhook_events (
    id uuid NOT NULL,
    provider text NOT NULL,
    connection_id uuid NOT NULL,
    dedupe_key text NOT NULL,
    payload jsonb NOT NULL,
    status text DEFAULT 'PENDING'::text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    next_attempt_at timestamp with time zone DEFAULT now() NOT NULL,
    locked_at timestamp with time zone,
    last_error_code text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT webhook_events_attempts_check CHECK ((attempts >= 0)),
    CONSTRAINT webhook_events_status_check CHECK ((status = ANY (ARRAY['PENDING'::text, 'PROCESSING'::text, 'DONE'::text, 'FAILED'::text, 'DEAD'::text])))
);
--> statement-breakpoint
CREATE TABLE public.audit_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid,
    business_id uuid,
    action text NOT NULL,
    entity_type text NOT NULL,
    entity_id uuid,
    old_data jsonb,
    new_data jsonb,
    ip_address text,
    user_agent text,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.businesses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    settings jsonb DEFAULT '{}'::jsonb,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.client_apps (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    slug text NOT NULL,
    business_id uuid NOT NULL,
    api_key_hash text NOT NULL,
    allowed_origins text[] DEFAULT '{}'::text[] NOT NULL,
    connection_id uuid,
    firebase_project_id text,
    firebase_sa_encrypted text,
    admin_emails text[] DEFAULT '{}'::text[] NOT NULL,
    deposit_default integer DEFAULT 5000 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    item_title text,
    connect_return_url text,
    fee_type text DEFAULT 'fixed'::text NOT NULL,
    fee_value numeric(12,2) DEFAULT 1 NOT NULL,
    owner_emails text[] DEFAULT '{}'::text[] NOT NULL,
    CONSTRAINT client_apps_deposit_default_check CHECK (((deposit_default >= 1) AND (deposit_default <= 1000000))),
    CONSTRAINT client_apps_fee_type_check CHECK ((fee_type = ANY (ARRAY['fixed'::text, 'percent'::text]))),
    CONSTRAINT client_apps_fee_value_check CHECK ((fee_value >= (0)::numeric))
);
--> statement-breakpoint
CREATE TABLE public.connect_invites (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    client_app_id uuid NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.device_push_tokens (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    business_id uuid NOT NULL,
    user_id uuid NOT NULL,
    platform text NOT NULL,
    expo_push_token text NOT NULL,
    device_label text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone,
    CONSTRAINT device_push_tokens_platform_check CHECK ((platform = ANY (ARRAY['ios'::text, 'android'::text])))
);
--> statement-breakpoint
CREATE TABLE public.expected_payments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    business_id uuid NOT NULL,
    store_id uuid,
    created_by uuid,
    amount numeric(12,2) NOT NULL,
    currency text DEFAULT 'ARS'::text NOT NULL,
    reference text,
    status text DEFAULT 'WAITING'::text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    provider text,
    connection_id uuid,
    provider_order_id text,
    checkout_url text,
    matched_transaction_id text,
    match_score integer,
    match_candidates jsonb DEFAULT '[]'::jsonb,
    matched_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT expected_payments_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT expected_payments_provider_check CHECK (((provider IS NULL) OR (provider = ANY (ARRAY['mercado_pago'::text, 'uala'::text, 'mock'::text])))),
    CONSTRAINT expected_payments_status_check CHECK ((status = ANY (ARRAY['WAITING'::text, 'MATCHED'::text, 'EXPIRED'::text, 'MANUAL_REVIEW'::text, 'CANCELLED'::text])))
);
--> statement-breakpoint
CREATE TABLE public.hub_charges (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    client_app_id uuid NOT NULL,
    booking_id text NOT NULL,
    external_reference text NOT NULL,
    amount integer NOT NULL,
    currency text DEFAULT 'ARS'::text NOT NULL,
    preference_id text,
    payment_id text,
    status text DEFAULT 'pending'::text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    idempotency_key text NOT NULL,
    firestore_synced boolean DEFAULT false NOT NULL,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    init_point text,
    payer_ref text,
    booking_status text,
    return_url text,
    fee_amount numeric(12,2),
    CONSTRAINT hub_charges_amount_check CHECK (((amount >= 1) AND (amount <= 1000000))),
    CONSTRAINT hub_charges_status_check CHECK ((status = ANY (ARRAY['creating'::text, 'pending'::text, 'approved'::text, 'rejected'::text, 'expired'::text, 'refunding'::text, 'refunded'::text, 'needs_refund'::text])))
);
--> statement-breakpoint
CREATE TABLE public.mp_oauth_states (
    state_hash text NOT NULL,
    business_id uuid NOT NULL,
    user_id uuid,
    nonce_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    invite_id uuid
);
--> statement-breakpoint
CREATE TABLE public.payment_connections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    business_id uuid NOT NULL,
    store_id uuid,
    provider text NOT NULL,
    provider_account_id text,
    label text,
    status text DEFAULT 'CONNECTED'::text NOT NULL,
    credentials_encrypted text NOT NULL,
    webhook_secret_encrypted text,
    last_sync_at timestamp with time zone,
    last_error text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    last_sync_source text,
    CONSTRAINT payment_connections_credentials_encrypted_check CHECK ((credentials_encrypted ~ '^enc:v[12]:'::text)),
    CONSTRAINT payment_connections_provider_check CHECK ((provider = ANY (ARRAY['mercado_pago'::text, 'uala'::text, 'mock'::text]))),
    CONSTRAINT payment_connections_status_check CHECK ((status = ANY (ARRAY['CONNECTED'::text, 'DEGRADED'::text, 'REAUTH_REQUIRED'::text, 'DISCONNECTED'::text, 'ERROR'::text]))),
    CONSTRAINT payment_connections_webhook_secret_encrypted_check CHECK (((webhook_secret_encrypted IS NULL) OR (webhook_secret_encrypted ~ '^enc:v[12]:'::text)))
);
--> statement-breakpoint
CREATE TABLE public.payment_tokens (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    business_id uuid NOT NULL,
    provider text NOT NULL,
    token_type text DEFAULT 'access'::text NOT NULL,
    token_value text NOT NULL,
    store_id uuid,
    metadata jsonb DEFAULT '{}'::jsonb,
    webhook_secret text,
    is_active boolean DEFAULT true,
    expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT payment_tokens_provider_check CHECK ((provider = ANY (ARRAY['mercado_pago'::text, 'uala'::text])))
);
--> statement-breakpoint
CREATE TABLE public.payments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    business_id uuid NOT NULL,
    store_id uuid,
    provider text NOT NULL,
    external_id text,
    amount numeric(10,2) NOT NULL,
    currency text DEFAULT 'ARS'::text,
    status text NOT NULL,
    description text,
    metadata jsonb DEFAULT '{}'::jsonb,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.push_subscriptions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    endpoint text NOT NULL,
    p256dh text NOT NULL,
    auth text NOT NULL,
    user_id uuid,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.rate_limit_counters (
    p_key text NOT NULL,
    window_started_at timestamp with time zone NOT NULL,
    request_count integer NOT NULL,
    CONSTRAINT rate_limit_counters_request_count_check CHECK ((request_count >= 1))
);
--> statement-breakpoint
CREATE TABLE public.stores (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    business_id uuid NOT NULL,
    name text NOT NULL,
    address text,
    phone text,
    is_active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.transactions (
    id text NOT NULL,
    business_id uuid NOT NULL,
    store_id uuid,
    type text NOT NULL,
    amount numeric(10,2) NOT NULL,
    description text,
    category text,
    status text DEFAULT 'completed'::text,
    provider text,
    external_id text,
    metadata jsonb DEFAULT '{}'::jsonb,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    currency text DEFAULT 'ARS'::text,
    occurred_at timestamp with time zone,
    provider_status text,
    connection_id uuid,
    expected_payment_id uuid,
    CONSTRAINT transactions_type_check CHECK ((type = ANY (ARRAY['income'::text, 'expense'::text])))
);
--> statement-breakpoint
CREATE TABLE public.user_notification_preferences (
    user_id uuid NOT NULL,
    business_id uuid NOT NULL,
    push_enabled boolean DEFAULT true NOT NULL,
    sound_enabled boolean DEFAULT true NOT NULL,
    email_enabled boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE public.users (
    id uuid NOT NULL,
    business_id uuid,
    email text NOT NULL,
    role text NOT NULL,
    first_name text,
    last_name text,
    assigned_store_id uuid,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT users_role_check CHECK ((role = ANY (ARRAY['admin'::text, 'owner'::text, 'employee'::text])))
);
--> statement-breakpoint
CREATE TABLE public.web_sso_identities (
    control_apps_user_id text NOT NULL,
    payalert_user_id uuid NOT NULL,
    CONSTRAINT web_sso_identities_control_apps_user_id_check CHECK (((char_length(control_apps_user_id) >= 1) AND (char_length(control_apps_user_id) <= 100)))
);
--> statement-breakpoint
CREATE TABLE public.web_sso_sessions (
    token_hash text NOT NULL,
    control_apps_user_id text NOT NULL,
    payalert_user_id uuid NOT NULL,
    remote_session_id text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    CONSTRAINT web_sso_sessions_remote_session_id_check CHECK (((char_length(remote_session_id) >= 1) AND (char_length(remote_session_id) <= 100))),
    CONSTRAINT web_sso_sessions_token_hash_check CHECK ((token_hash ~ '^[0-9a-f]{64}$'::text))
);
--> statement-breakpoint
CREATE TABLE public.webhook_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    provider text NOT NULL,
    event_type text,
    payload jsonb NOT NULL,
    headers jsonb,
    status text DEFAULT 'received'::text NOT NULL,
    signature_valid boolean,
    signature_received text,
    signature_calculated text,
    error_message text,
    processing_time_ms integer,
    store_id uuid,
    transaction_id text,
    created_at timestamp with time zone DEFAULT timezone('utc'::text, now()) NOT NULL,
    processed_at timestamp with time zone,
    business_id uuid,
    external_id text,
    CONSTRAINT webhook_logs_provider_check CHECK ((provider = ANY (ARRAY['mercado_pago'::text, 'uala'::text, 'mock'::text]))),
    CONSTRAINT webhook_logs_status_check CHECK ((status = ANY (ARRAY['received'::text, 'processing'::text, 'completed'::text, 'failed'::text, 'invalid'::text, 'unmatched'::text, 'ignored'::text])))
);
--> statement-breakpoint
ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.businesses
    ADD CONSTRAINT businesses_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.client_apps
    ADD CONSTRAINT client_apps_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.client_apps
    ADD CONSTRAINT client_apps_slug_key UNIQUE (slug);
--> statement-breakpoint
ALTER TABLE ONLY public.connect_invites
    ADD CONSTRAINT connect_invites_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.connect_invites
    ADD CONSTRAINT connect_invites_token_hash_key UNIQUE (token_hash);
--> statement-breakpoint
ALTER TABLE ONLY public.device_push_tokens
    ADD CONSTRAINT device_push_tokens_expo_push_token_key UNIQUE (expo_push_token);
--> statement-breakpoint
ALTER TABLE ONLY public.device_push_tokens
    ADD CONSTRAINT device_push_tokens_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.expected_payments
    ADD CONSTRAINT expected_payments_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.hub_charges
    ADD CONSTRAINT hub_charges_client_app_id_booking_id_key UNIQUE (client_app_id, booking_id);
--> statement-breakpoint
ALTER TABLE ONLY public.hub_charges
    ADD CONSTRAINT hub_charges_external_reference_key UNIQUE (external_reference);
--> statement-breakpoint
ALTER TABLE ONLY public.hub_charges
    ADD CONSTRAINT hub_charges_idempotency_key_key UNIQUE (idempotency_key);
--> statement-breakpoint
ALTER TABLE ONLY public.hub_charges
    ADD CONSTRAINT hub_charges_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.mp_oauth_states
    ADD CONSTRAINT mp_oauth_states_pkey PRIMARY KEY (state_hash);
--> statement-breakpoint
ALTER TABLE ONLY public.payment_connections
    ADD CONSTRAINT payment_connections_id_business_id_key UNIQUE (id, business_id);
--> statement-breakpoint
ALTER TABLE ONLY public.payment_connections
    ADD CONSTRAINT payment_connections_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.payment_tokens
    ADD CONSTRAINT payment_tokens_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_endpoint_key UNIQUE (endpoint);
--> statement-breakpoint
ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.rate_limit_counters
    ADD CONSTRAINT rate_limit_counters_pkey PRIMARY KEY (p_key, window_started_at);
--> statement-breakpoint
ALTER TABLE ONLY public.stores
    ADD CONSTRAINT stores_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.transactions
    ADD CONSTRAINT transactions_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.user_notification_preferences
    ADD CONSTRAINT user_notification_preferences_pkey PRIMARY KEY (user_id, business_id);
--> statement-breakpoint
ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_key UNIQUE (email);
--> statement-breakpoint
ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.web_sso_identities
    ADD CONSTRAINT web_sso_identities_control_apps_user_id_payalert_user_id_key UNIQUE (control_apps_user_id, payalert_user_id);
--> statement-breakpoint
ALTER TABLE ONLY public.web_sso_identities
    ADD CONSTRAINT web_sso_identities_payalert_user_id_key UNIQUE (payalert_user_id);
--> statement-breakpoint
ALTER TABLE ONLY public.web_sso_identities
    ADD CONSTRAINT web_sso_identities_pkey PRIMARY KEY (control_apps_user_id);
--> statement-breakpoint
ALTER TABLE ONLY public.web_sso_sessions
    ADD CONSTRAINT web_sso_sessions_pkey PRIMARY KEY (token_hash);
--> statement-breakpoint
ALTER TABLE ONLY public.web_sso_sessions
    ADD CONSTRAINT web_sso_sessions_remote_session_id_key UNIQUE (remote_session_id);
--> statement-breakpoint
ALTER TABLE ONLY public.webhook_events
    ADD CONSTRAINT webhook_events_pkey PRIMARY KEY (id);
--> statement-breakpoint
ALTER TABLE ONLY public.webhook_events
    ADD CONSTRAINT webhook_events_provider_dedupe_key_key UNIQUE (provider, dedupe_key);
--> statement-breakpoint
ALTER TABLE ONLY public.webhook_logs
    ADD CONSTRAINT webhook_logs_pkey PRIMARY KEY (id);
--> statement-breakpoint
CREATE INDEX audit_logs_browser_connect_latest_idx ON public.audit_logs USING btree (entity_id, created_at DESC, id DESC) WHERE (action = 'browser_connect_link'::text);
--> statement-breakpoint
CREATE INDEX audit_logs_tenant_created_idx ON public.audit_logs USING btree (business_id, created_at DESC);
--> statement-breakpoint
CREATE INDEX device_push_tokens_business_idx ON public.device_push_tokens USING btree (business_id) WHERE (revoked_at IS NULL);
--> statement-breakpoint
CREATE INDEX device_push_tokens_user_business_idx ON public.device_push_tokens USING btree (user_id, business_id) WHERE (revoked_at IS NULL);
--> statement-breakpoint
CREATE INDEX hub_charges_firestore_retry ON public.hub_charges USING btree (updated_at) WHERE (firestore_synced = false);
--> statement-breakpoint
CREATE INDEX hub_charges_pending_expiry ON public.hub_charges USING btree (expires_at) WHERE (status = 'pending'::text);
--> statement-breakpoint
CREATE INDEX idx_audit_logs_business_id ON public.audit_logs USING btree (business_id);
--> statement-breakpoint
CREATE INDEX idx_audit_logs_created_at ON public.audit_logs USING btree (created_at DESC);
--> statement-breakpoint
CREATE INDEX idx_audit_logs_entity ON public.audit_logs USING btree (entity_type, entity_id);
--> statement-breakpoint
CREATE INDEX idx_audit_logs_user_id ON public.audit_logs USING btree (user_id);
--> statement-breakpoint
CREATE INDEX idx_expected_payments_open ON public.expected_payments USING btree (business_id, status, expires_at);
--> statement-breakpoint
CREATE INDEX idx_expected_payments_waiting_business_id ON public.expected_payments USING btree (business_id, id) WHERE (status = 'WAITING'::text);
--> statement-breakpoint
CREATE INDEX idx_payment_connections_business ON public.payment_connections USING btree (business_id, provider);
--> statement-breakpoint
CREATE INDEX idx_payment_tokens_business_provider ON public.payment_tokens USING btree (business_id, provider);
--> statement-breakpoint
CREATE INDEX idx_payments_created_at ON public.payments USING btree (created_at);
--> statement-breakpoint
CREATE INDEX idx_payments_store_status ON public.payments USING btree (store_id, status);
--> statement-breakpoint
CREATE INDEX idx_push_subscriptions_user_id ON public.push_subscriptions USING btree (user_id);
--> statement-breakpoint
CREATE INDEX idx_stores_business_active ON public.stores USING btree (business_id, is_active);
--> statement-breakpoint
CREATE INDEX idx_transactions_business_store_date ON public.transactions USING btree (business_id, store_id, created_at DESC);
--> statement-breakpoint
CREATE INDEX idx_transactions_business_type_date ON public.transactions USING btree (business_id, type, created_at DESC);
--> statement-breakpoint
CREATE INDEX idx_transactions_latest ON public.transactions USING btree (business_id, created_at DESC, id);
--> statement-breakpoint
CREATE INDEX idx_transactions_type_business ON public.transactions USING btree (type, business_id) WHERE (type = ANY (ARRAY['income'::text, 'expense'::text]));
--> statement-breakpoint
CREATE INDEX idx_users_business_role ON public.users USING btree (business_id, role);
--> statement-breakpoint
CREATE INDEX idx_webhook_logs_business ON public.webhook_logs USING btree (business_id, created_at DESC);
--> statement-breakpoint
CREATE INDEX idx_webhook_logs_created_at ON public.webhook_logs USING btree (created_at DESC);
--> statement-breakpoint
CREATE INDEX idx_webhook_logs_provider ON public.webhook_logs USING btree (provider);
--> statement-breakpoint
CREATE INDEX idx_webhook_logs_status ON public.webhook_logs USING btree (status);
--> statement-breakpoint
CREATE INDEX mp_oauth_states_expiry_idx ON public.mp_oauth_states USING btree (expires_at);
--> statement-breakpoint
CREATE INDEX rate_limit_counters_window_started_at_idx ON public.rate_limit_counters USING btree (window_started_at);
--> statement-breakpoint
CREATE UNIQUE INDEX transactions_expected_payment_id_unique ON public.transactions USING btree (expected_payment_id) WHERE (expected_payment_id IS NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX uq_expected_payments_matched_tx ON public.expected_payments USING btree (matched_transaction_id) WHERE (matched_transaction_id IS NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX uq_expected_payments_provider_order ON public.expected_payments USING btree (provider, provider_order_id);
--> statement-breakpoint
CREATE UNIQUE INDEX uq_payment_connections_provider_account ON public.payment_connections USING btree (provider, provider_account_id) WHERE ((provider_account_id IS NOT NULL) AND (status <> 'DISCONNECTED'::text));
--> statement-breakpoint
CREATE UNIQUE INDEX uq_transactions_provider_external ON public.transactions USING btree (provider, external_id);
--> statement-breakpoint
CREATE INDEX web_sso_sessions_expiration_idx ON public.web_sso_sessions USING btree (expires_at);
--> statement-breakpoint
CREATE INDEX web_sso_sessions_identity_idx ON public.web_sso_sessions USING btree (control_apps_user_id, payalert_user_id);
--> statement-breakpoint
CREATE INDEX webhook_events_status_next_attempt_idx ON public.webhook_events USING btree (status, next_attempt_at);
--> statement-breakpoint
ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.client_apps
    ADD CONSTRAINT client_apps_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.client_apps
    ADD CONSTRAINT client_apps_connection_business_fkey FOREIGN KEY (connection_id, business_id) REFERENCES public.payment_connections(id, business_id);
--> statement-breakpoint
ALTER TABLE ONLY public.connect_invites
    ADD CONSTRAINT connect_invites_client_app_id_fkey FOREIGN KEY (client_app_id) REFERENCES public.client_apps(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.device_push_tokens
    ADD CONSTRAINT device_push_tokens_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.device_push_tokens
    ADD CONSTRAINT device_push_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.expected_payments
    ADD CONSTRAINT expected_payments_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.expected_payments
    ADD CONSTRAINT expected_payments_connection_id_fkey FOREIGN KEY (connection_id) REFERENCES public.payment_connections(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.expected_payments
    ADD CONSTRAINT expected_payments_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.expected_payments
    ADD CONSTRAINT expected_payments_matched_transaction_id_fkey FOREIGN KEY (matched_transaction_id) REFERENCES public.transactions(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.expected_payments
    ADD CONSTRAINT expected_payments_store_id_fkey FOREIGN KEY (store_id) REFERENCES public.stores(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.users
    ADD CONSTRAINT fk_assigned_store FOREIGN KEY (assigned_store_id) REFERENCES public.stores(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.hub_charges
    ADD CONSTRAINT hub_charges_client_app_id_fkey FOREIGN KEY (client_app_id) REFERENCES public.client_apps(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.mp_oauth_states
    ADD CONSTRAINT mp_oauth_states_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.mp_oauth_states
    ADD CONSTRAINT mp_oauth_states_invite_id_fkey FOREIGN KEY (invite_id) REFERENCES public.connect_invites(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.mp_oauth_states
    ADD CONSTRAINT mp_oauth_states_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.payment_connections
    ADD CONSTRAINT payment_connections_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.payment_connections
    ADD CONSTRAINT payment_connections_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.payment_connections
    ADD CONSTRAINT payment_connections_store_id_fkey FOREIGN KEY (store_id) REFERENCES public.stores(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.payment_tokens
    ADD CONSTRAINT payment_tokens_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.payment_tokens
    ADD CONSTRAINT payment_tokens_store_id_fkey FOREIGN KEY (store_id) REFERENCES public.stores(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_store_id_fkey FOREIGN KEY (store_id) REFERENCES public.stores(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.stores
    ADD CONSTRAINT stores_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.transactions
    ADD CONSTRAINT transactions_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.transactions
    ADD CONSTRAINT transactions_connection_id_fkey FOREIGN KEY (connection_id) REFERENCES public.payment_connections(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.transactions
    ADD CONSTRAINT transactions_expected_payment_id_fkey FOREIGN KEY (expected_payment_id) REFERENCES public.expected_payments(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.transactions
    ADD CONSTRAINT transactions_store_id_fkey FOREIGN KEY (store_id) REFERENCES public.stores(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.user_notification_preferences
    ADD CONSTRAINT user_notification_preferences_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.user_notification_preferences
    ADD CONSTRAINT user_notification_preferences_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.web_sso_identities
    ADD CONSTRAINT web_sso_identities_payalert_user_id_fkey FOREIGN KEY (payalert_user_id) REFERENCES public.users(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.web_sso_sessions
    ADD CONSTRAINT web_sso_sessions_control_apps_user_id_payalert_user_id_fkey FOREIGN KEY (control_apps_user_id, payalert_user_id) REFERENCES public.web_sso_identities(control_apps_user_id, payalert_user_id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.webhook_logs
    ADD CONSTRAINT webhook_logs_business_id_fkey FOREIGN KEY (business_id) REFERENCES public.businesses(id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE ONLY public.webhook_logs
    ADD CONSTRAINT webhook_logs_store_id_fkey FOREIGN KEY (store_id) REFERENCES public.stores(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ONLY public.webhook_logs
    ADD CONSTRAINT webhook_logs_transaction_id_fkey FOREIGN KEY (transaction_id) REFERENCES public.transactions(id) ON DELETE SET NULL;
--> statement-breakpoint
CREATE FUNCTION public.admin_client_app_metrics(p_app_ids uuid[]) RETURNS TABLE(app_id uuid, total bigint, approved bigint, pending bigint, approved_amount bigint, latest_charge_at timestamp with time zone, attempt_at timestamp with time zone, attempt_status text, attempt_code text)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select app.id, charges.total, charges.approved, charges.pending,
    charges.approved_amount, charges.latest_charge_at, attempt.created_at,
    case when jsonb_typeof(attempt.new_data -> 'status') in ('number', 'string') then attempt.new_data ->> 'status' end,
    case when jsonb_typeof(attempt.new_data -> 'code') = 'string' then attempt.new_data ->> 'code' end
  from public.client_apps as app
  cross join lateral (
    select count(*) as total,
      count(*) filter (where c.status = 'approved') as approved,
      count(*) filter (where c.status = 'pending') as pending,
      coalesce(sum(c.amount) filter (where c.status = 'approved'), 0) as approved_amount,
      max(c.created_at) as latest_charge_at
    from public.hub_charges as c
    where c.client_app_id = app.id
  ) as charges
  left join lateral (
    select l.created_at, l.new_data from public.audit_logs as l
    where l.entity_id = app.id and l.action = 'browser_connect_link'
    order by l.created_at desc, l.id desc limit 1
  ) as attempt on true
  where app.id = any (p_app_ids);
$$;
--> statement-breakpoint
CREATE FUNCTION public.claim_webhook_events(p_limit integer, p_now timestamp with time zone, p_locked_before timestamp with time zone) RETURNS SETOF public.webhook_events
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  with candidates as (
    select e.id
    from public.webhook_events as e
    where (e.status in ('PENDING', 'FAILED') and e.next_attempt_at <= p_now)
       or (e.status = 'PROCESSING' and e.locked_at < p_locked_before)
    order by e.next_attempt_at, e.created_at
    limit p_limit
    for update of e skip locked
  ), claimed as (
    update public.webhook_events as e
    set status = 'PROCESSING', locked_at = p_now, updated_at = p_now
    from candidates as c
    where e.id = c.id
    returning e.*
  )
  select * from claimed;
$$;
--> statement-breakpoint
CREATE FUNCTION public.rate_limit_hit(p_key text, p_window_seconds integer, p_limit integer) RETURNS TABLE(allowed boolean, remaining integer, retry_after integer)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
DECLARE
  v_window_epoch bigint;
  v_window_start timestamptz;
  v_count integer;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_key IS NULL OR p_window_seconds < 1 OR p_limit < 1 THEN
    RAISE EXCEPTION 'invalid rate limit parameters';
  END IF;

  v_window_epoch := floor(extract(epoch FROM v_now) / p_window_seconds)::bigint;
  v_window_start := to_timestamp(v_window_epoch * p_window_seconds);

  INSERT INTO public.rate_limit_counters AS counters (p_key, window_started_at, request_count)
  VALUES (rate_limit_hit.p_key, v_window_start, 1)
  ON CONFLICT ON CONSTRAINT rate_limit_counters_pkey
  DO UPDATE SET request_count = counters.request_count + 1
  RETURNING counters.request_count INTO v_count;

  RETURN QUERY SELECT
    v_count <= p_limit,
    greatest(0, p_limit - v_count),
    greatest(1, ceil(extract(epoch FROM (v_window_start + make_interval(secs => p_window_seconds) - v_now)))::integer);
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.review_expected_payment_matches(p_business_id uuid, p_store_id uuid, p_transaction_id text, p_candidates jsonb) RETURNS void
    LANGUAGE sql
    SET search_path TO ''
    AS $$
    UPDATE public.expected_payments AS expected
    SET status = 'MANUAL_REVIEW',
        match_score = (candidate.evidence ->> 'score')::integer,
        match_candidates = jsonb_build_array(candidate.evidence || jsonb_build_object('transaction_id', p_transaction_id))
    FROM jsonb_to_recordset(p_candidates) AS candidate(id uuid, evidence jsonb)
    WHERE expected.id = candidate.id
      AND expected.business_id = p_business_id
      AND (p_store_id IS NULL OR expected.store_id = p_store_id)
      AND expected.status = 'WAITING';
$$;
--> statement-breakpoint
CREATE FUNCTION public.update_updated_at_column() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    NEW.updated_at = timezone('utc'::text, now());
    RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION public.webhook_queue_metrics(p_now timestamp with time zone) RETURNS TABLE(pending bigint, dead bigint, oldest_pending_age_seconds double precision)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'pg_catalog', 'public'
    AS $$
  select
    count(*) filter (where e.status in ('PENDING', 'FAILED')) as pending,
    count(*) filter (where e.status = 'DEAD') as dead,
    coalesce(extract(epoch from (p_now - min(e.created_at) filter (where e.status in ('PENDING', 'FAILED')))), 0)::double precision as oldest_pending_age_seconds
  from public.webhook_events as e;
$$;
--> statement-breakpoint
CREATE TRIGGER trigger_user_notification_preferences_updated_at BEFORE UPDATE ON public.user_notification_preferences FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
--> statement-breakpoint
CREATE TRIGGER update_businesses_updated_at BEFORE UPDATE ON public.businesses FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
--> statement-breakpoint
CREATE TRIGGER update_expected_payments_updated_at BEFORE UPDATE ON public.expected_payments FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
--> statement-breakpoint
CREATE TRIGGER update_payment_connections_updated_at BEFORE UPDATE ON public.payment_connections FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
--> statement-breakpoint
CREATE TRIGGER update_payment_tokens_updated_at BEFORE UPDATE ON public.payment_tokens FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
--> statement-breakpoint
CREATE TRIGGER update_payments_updated_at BEFORE UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
--> statement-breakpoint
CREATE TRIGGER update_stores_updated_at BEFORE UPDATE ON public.stores FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
--> statement-breakpoint
CREATE TRIGGER update_transactions_updated_at BEFORE UPDATE ON public.transactions FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
--> statement-breakpoint
CREATE TRIGGER update_users_updated_at BEFORE UPDATE ON public.users FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
