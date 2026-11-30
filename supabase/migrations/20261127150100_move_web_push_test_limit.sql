do $migration$
begin
  -- Conserva la última prueba y evita escrituras en la tabla anterior durante el traslado.
  lock table public.web_push_test_limits in access exclusive mode;

  alter table public.households
    add column web_push_last_test_at timestamptz;

  grant update (web_push_last_test_at) on public.households to service_role;

  update public.households as household
  set web_push_last_test_at = limits.sent_at
  from public.web_push_test_limits as limits
  where household.id = limits.household_id;

  -- Los miembros pueden editar su espacio, pero solo el servidor registra una prueba.
  create function public.protect_web_push_test_timestamp()
  returns trigger language plpgsql set search_path = '' as $$
  begin
    if tg_op = 'INSERT' then
      if new.web_push_last_test_at is null then
        return new;
      end if;
    elsif new.web_push_last_test_at is not distinct from old.web_push_last_test_at then
      return new;
    end if;

    raise exception 'Solo el servidor puede registrar el envío de una prueba push.'
      using errcode = '42501';
  end;
  $$;

  revoke execute on function public.protect_web_push_test_timestamp() from public, anon, authenticated;

  create trigger protect_web_push_test_timestamp
  before insert or update of web_push_last_test_at on public.households
  for each row
  when (current_user in ('anon', 'authenticated'))
  execute function public.protect_web_push_test_timestamp();

  -- El UPDATE condicional reclama el envío de forma atómica por espacio.
  create or replace function public.claim_web_push_test(p_household uuid)
  returns boolean language sql set search_path = '' as $$
    with claim as (
      update public.households
      set web_push_last_test_at = now()
      where id = p_household
        and (web_push_last_test_at is null or web_push_last_test_at <= now() - interval '1 minute')
      returning 1
    )
    select exists (select 1 from claim);
  $$;

  drop table public.web_push_test_limits;
end;
$migration$;
