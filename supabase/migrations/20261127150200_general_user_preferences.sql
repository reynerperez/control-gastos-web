do $migration$
begin
  -- El cambio de nombre conserva los datos, permisos y valores por defecto.
  alter table public.web_push_preferences rename to user_preferences;
  alter table public.user_preferences rename column payment_reminders to web_push_payment_reminders;
  alter table public.user_preferences rename column card_recommendation to web_push_card_recommendation;
  alter table public.user_preferences rename constraint web_push_preferences_pkey to user_preferences_pkey;
  alter table public.user_preferences rename constraint web_push_preferences_user_id_fkey to user_preferences_user_id_fkey;
  alter policy web_push_preferences_own on public.user_preferences rename to user_preferences_own;

  create or replace function public.web_push_recipients(p_household uuid, p_kind text)
  returns setof public.web_push_subscriptions language sql stable set search_path = '' as $$
    select subscription.*
    from public.household_members member
    join public.web_push_subscriptions subscription on subscription.user_id = member.user_id
    left join public.user_preferences preference on preference.user_id = member.user_id
    where member.household_id = p_household
      and case p_kind
        when 'test' then true
        when 'payment' then preference.web_push_payment_reminders
        when 'recommendation' then preference.web_push_card_recommendation
        else false
      end;
  $$;

  create or replace function public.web_push_due_households()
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
        join public.user_preferences preference on preference.user_id = member.user_id
        where member.household_id = household.id
          and case extract(hour from local_time.value)
            when 9 then preference.web_push_payment_reminders
            when 10 then preference.web_push_card_recommendation
            else false
          end
      );
  $$;

  drop function public.claim_web_push_test(uuid);
  drop trigger protect_web_push_test_timestamp on public.households;
  drop function public.protect_web_push_test_timestamp();
  alter table public.households drop column web_push_last_test_at;
end;
$migration$;
