begin;

create index if not exists audit_logs_browser_connect_latest_idx
  on public.audit_logs (entity_id, created_at desc, id desc)
  where action = 'browser_connect_link';

create or replace function public.admin_client_app_metrics(p_app_ids uuid[])
returns table (app_id uuid, total bigint, approved bigint, pending bigint,
  approved_amount bigint, latest_charge_at timestamptz,
  attempt_at timestamptz, attempt_status text, attempt_code text)
language sql stable security invoker set search_path = ''
as $$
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
    where l.entity_id = app.id::text and l.action = 'browser_connect_link'
    order by l.created_at desc, l.id desc limit 1
  ) as attempt on true
  where app.id = any (p_app_ids);
$$;

revoke all on function public.admin_client_app_metrics(uuid[]) from public, anon, authenticated;
grant execute on function public.admin_client_app_metrics(uuid[]) to service_role;

commit;