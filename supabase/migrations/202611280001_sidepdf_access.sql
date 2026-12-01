begin;

-- Existing SidePDF purchase records remain authoritative.
create table if not exists public.sidepdf_purchases (
    transaction_id text primary key,
    user_id uuid not null references auth.users(id) on delete cascade,
    plan text not null check (plan in ('monthly', 'annual', 'lifetime')),
    valid_until timestamptz,
    revoked boolean not null default false,
    updated_at timestamptz not null default now(),
    check ((plan = 'lifetime') = (valid_until is null))
);
alter table public.sidepdf_purchases add column if not exists paddle_event_at timestamptz;
create unique index if not exists sidepdf_purchases_pkey on public.sidepdf_purchases (transaction_id);
create index if not exists sidepdf_purchases_user_id_idx on public.sidepdf_purchases (user_id);

-- Written before the checkout is handed to the customer. An unfinished checkout grants no access.
create table if not exists public.sidepdf_checkouts (
    transaction_id text primary key,
    user_id uuid not null references auth.users(id) on delete cascade,
    plan text not null check (plan in ('monthly', 'annual', 'lifetime')),
    created_at timestamptz not null default now()
);

create table if not exists public.sidepdf_events (
    event_id text primary key,
    event_type text not null,
    processed_at timestamptz not null default now()
);

alter table public.sidepdf_purchases enable row level security;
alter table public.sidepdf_checkouts enable row level security;
alter table public.sidepdf_events enable row level security;
revoke all on public.sidepdf_purchases, public.sidepdf_checkouts, public.sidepdf_events from public, anon, authenticated;
grant select, insert, update on public.sidepdf_purchases, public.sidepdf_checkouts, public.sidepdf_events to service_role;

create or replace function public.sidepdf_record_purchase(p_event_id text, p_event_type text, p_purchase jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare
    txn text := p_purchase->>'transaction_id';
    initial_txn text := p_purchase->>'checkout_transaction_id';
    owner_id uuid := (p_purchase->>'user_id')::uuid;
    paid_plan text := p_purchase->>'plan';
    period_end timestamptz := (p_purchase->>'valid_until')::timestamptz;
    event_time timestamptz := (p_purchase->>'occurred_at')::timestamptz;
    verified_owner uuid;
    original_plan text;
begin
    insert into public.sidepdf_events(event_id, event_type)
    values (p_event_id, p_event_type) on conflict do nothing;
    if not found then return; end if;

    select user_id, plan into verified_owner, original_plan from public.sidepdf_checkouts where transaction_id = initial_txn;
    if not found then
        -- Before the checkout registry, only already-recorded purchases establish ownership.
        select user_id, plan into verified_owner, original_plan from public.sidepdf_purchases where transaction_id in (initial_txn, txn)
        order by (transaction_id = initial_txn) desc limit 1;
    end if;
    if verified_owner is null or verified_owner is distinct from owner_id
       or (initial_txn = txn and original_plan is distinct from paid_plan) then
        raise exception 'Unrecognized checkout or mismatched purchase owner/plan';
    end if;
    if event_time is null or initial_txn is null or paid_plan not in ('monthly','annual','lifetime')
       or (paid_plan = 'lifetime') <> (period_end is null) then
        raise exception 'Invalid purchase';
    end if;

    insert into public.sidepdf_purchases as p (transaction_id, user_id, plan, valid_until, revoked, updated_at, paddle_event_at)
    values (txn, verified_owner, paid_plan, period_end, (p_purchase->>'revoked')::boolean, now(), event_time)
    on conflict (transaction_id) do update set
        revoked = excluded.revoked,
        updated_at = now(),
        paddle_event_at = excluded.paddle_event_at
    where p.user_id = excluded.user_id and p.plan = excluded.plan
      and (p.paddle_event_at is null or excluded.paddle_event_at >= p.paddle_event_at);
    -- An older event is acknowledged. A mismatched transaction is never reassigned.
    if not found and exists (select from public.sidepdf_purchases where transaction_id = txn
        and (user_id is distinct from verified_owner or plan is distinct from paid_plan)) then
        raise exception 'Existing purchase mismatch';
    end if;
end
$$;
revoke all on function public.sidepdf_record_purchase(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.sidepdf_record_purchase(text, text, jsonb) to service_role;

create or replace function public.sidepdf_my_access()
returns jsonb language sql stable security definer set search_path = '' as $$
    select coalesce((
        select jsonb_build_object('pro', true, 'plan', p.plan, 'valid_until', p.valid_until)
        from public.sidepdf_purchases p
        where p.user_id = (select auth.uid()) and p.revoked = false
          and ((p.plan = 'lifetime' and p.valid_until is null)
               or (p.plan in ('monthly', 'annual') and p.valid_until > now()))
        order by (p.plan = 'lifetime') desc, p.valid_until desc, p.transaction_id
        limit 1
    ), jsonb_build_object('pro', false, 'plan', null, 'valid_until', null));
$$;
revoke all on function public.sidepdf_my_access() from public, anon;
grant execute on function public.sidepdf_my_access() to authenticated;

notify pgrst, 'reload schema';
commit;
