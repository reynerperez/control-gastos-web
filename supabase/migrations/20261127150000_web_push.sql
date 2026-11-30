alter table public.households
  add column notification_timezone text not null default 'America/Merida',
  add constraint households_notification_timezone_valid
    check (timezone(notification_timezone, timestamptz '2000-01-01 00:00:00+00') is not null);

create table public.web_push_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  payment_reminders boolean not null default false,
  card_recommendation boolean not null default false
);

create table public.web_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  endpoint text not null unique check (length(endpoint) <= 2048),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$')
);
create index on public.web_push_subscriptions (user_id);

alter table public.web_push_preferences enable row level security;
alter table public.web_push_subscriptions enable row level security;
create policy web_push_preferences_own on public.web_push_preferences
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy web_push_subscriptions_own on public.web_push_subscriptions
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.web_push_preferences, public.web_push_subscriptions to authenticated;

create table public.web_push_deliveries (
  subscription_id uuid references public.web_push_subscriptions(id) on delete cascade,
  event_key text,
  claimed_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (subscription_id, event_key)
);

create table public.web_push_test_limits (
  household_id uuid primary key references public.households(id) on delete cascade,
  sent_at timestamptz not null default now()
);

create table public.web_push_recommendations (
  household_id uuid primary key references public.households(id) on delete cascade,
  method_id uuid,
  changed_on date
);

alter table public.web_push_deliveries enable row level security;
alter table public.web_push_test_limits enable row level security;
alter table public.web_push_recommendations enable row level security;
revoke all on public.web_push_deliveries, public.web_push_test_limits, public.web_push_recommendations from anon, authenticated;
grant all on public.web_push_preferences, public.web_push_subscriptions, public.web_push_deliveries,
  public.web_push_test_limits, public.web_push_recommendations to service_role;

create function public.claim_web_push_delivery(p_subscription uuid, p_event text)
returns boolean language sql set search_path = '' as $$
  with claim as (
    insert into public.web_push_deliveries (subscription_id, event_key)
    values (p_subscription, p_event)
    on conflict (subscription_id, event_key) do update set claimed_at = now()
      where web_push_deliveries.finished_at is null
        and web_push_deliveries.claimed_at < now() - interval '5 minutes'
    returning 1
  )
  select exists (select 1 from claim);
$$;

create function public.claim_web_push_test(p_household uuid)
returns boolean language sql set search_path = '' as $$
  with claim as (
    insert into public.web_push_test_limits (household_id) values (p_household)
    on conflict (household_id) do update set sent_at = now()
      where web_push_test_limits.sent_at <= now() - interval '1 minute'
    returning 1
  )
  select exists (select 1 from claim);
$$;

-- Conserva el día del cambio para permitir reintentos dentro de la ventana de envío.
create function public.record_web_push_recommendation(p_household uuid, p_method uuid, p_day date)
returns date language sql set search_path = '' as $$
  insert into public.web_push_recommendations (household_id, method_id)
  values (p_household, p_method)
  on conflict (household_id) do update set
    changed_on = case
      when web_push_recommendations.method_id is distinct from excluded.method_id then p_day
      else web_push_recommendations.changed_on
    end,
    method_id = excluded.method_id
  returning changed_on;
$$;

revoke execute on function public.claim_web_push_delivery(uuid, text),
  public.claim_web_push_test(uuid), public.record_web_push_recommendation(uuid, uuid, date)
  from public, anon, authenticated;
grant execute on function public.claim_web_push_delivery(uuid, text),
  public.claim_web_push_test(uuid), public.record_web_push_recommendation(uuid, uuid, date)
  to service_role;

create function public.web_push_recipients(p_household uuid, p_kind text)
returns setof public.web_push_subscriptions language sql stable set search_path = '' as $$
  select subscription.*
  from public.household_members member
  join public.web_push_subscriptions subscription on subscription.user_id = member.user_id
  left join public.web_push_preferences preference on preference.user_id = member.user_id
  where member.household_id = p_household
    and case p_kind
      when 'test' then true
      when 'payment' then preference.payment_reminders
      when 'recommendation' then preference.card_recommendation
      else false
    end;
$$;

create function public.web_push_due_households()
returns table (id uuid, local_day date, local_hour integer)
language sql stable set search_path = '' as $$
  select household.id, local_time.value::date, extract(hour from local_time.value)::integer
  from public.households household
  cross join lateral (
    select statement_timestamp() at time zone household.notification_timezone as value
  ) local_time
  where extract(hour from local_time.value) in (9, 10)
    and exists (
      select 1 from public.household_members member
      join public.web_push_subscriptions subscription on subscription.user_id = member.user_id
      where member.household_id = household.id
    );
$$;

revoke execute on function public.web_push_recipients(uuid, text), public.web_push_due_households()
  from public, anon, authenticated;
grant execute on function public.web_push_recipients(uuid, text), public.web_push_due_households()
  to service_role;
