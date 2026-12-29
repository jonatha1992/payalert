begin;

-- Explicit operator-managed mapping. Neither SSO routes nor browsers write identities.
create table public.web_sso_identities (
  control_apps_user_id text primary key check (char_length(control_apps_user_id) between 1 and 100),
  payalert_user_id uuid not null unique references public.users(id) on delete cascade,
  unique (control_apps_user_id, payalert_user_id)
);

create table public.web_sso_sessions (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  control_apps_user_id text not null,
  payalert_user_id uuid not null,
  remote_session_id text not null unique check (char_length(remote_session_id) between 1 and 100),
  expires_at timestamptz not null,
  foreign key (control_apps_user_id, payalert_user_id)
    references public.web_sso_identities(control_apps_user_id, payalert_user_id) on delete cascade
);

create index web_sso_sessions_identity_idx on public.web_sso_sessions (control_apps_user_id, payalert_user_id);
create index web_sso_sessions_expiration_idx on public.web_sso_sessions (expires_at);

alter table public.web_sso_identities enable row level security;
alter table public.web_sso_sessions enable row level security;
revoke all on public.web_sso_identities, public.web_sso_sessions from public, anon, authenticated, service_role;
grant select on public.web_sso_identities to service_role;
grant select, insert, delete on public.web_sso_sessions to service_role;

commit;