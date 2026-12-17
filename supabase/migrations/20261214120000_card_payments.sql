-- Un corte confirmado conserva el importe y vencimiento del estado de cuenta.
-- Los abonos pertenecen a un corte y no generan operaciones de ingreso o gasto.
create table public.card_statements (
  payment_method_id uuid not null references public.payment_methods(id) on delete cascade,
  closing_date date not null check (isfinite(closing_date)),
  due_date date not null check (isfinite(due_date) and due_date >= closing_date),
  amount_due numeric(12,2) not null check (amount_due between 0 and 9999999999.99),
  primary key (payment_method_id, closing_date)
);

create table public.card_payments (
  id uuid primary key default gen_random_uuid(),
  payment_method_id uuid not null,
  closing_date date not null,
  amount numeric(12,2) not null check (amount between 0.01 and 9999999999.99),
  paid_on date not null check (isfinite(paid_on)),
  user_id uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (payment_method_id, closing_date)
    references public.card_statements(payment_method_id, closing_date) on delete cascade
);
create index card_payments_statement_idx on public.card_payments(payment_method_id, closing_date);

alter table public.card_statements enable row level security;
alter table public.card_payments enable row level security;
revoke all on public.card_statements, public.card_payments from public, anon, authenticated;
grant select on public.card_statements, public.card_payments to authenticated, service_role;
grant insert (payment_method_id, closing_date, due_date, amount_due),
  update (due_date, amount_due) on public.card_statements to authenticated;
grant insert (id, payment_method_id, closing_date, amount, paid_on),
  update (amount, paid_on), delete on public.card_payments to authenticated;

-- El acceso sigue al método de pago, incluso si se mueve a otro espacio.
create policy card_statements_select on public.card_statements for select to authenticated
  using (exists (
    select 1 from public.payment_methods p where p.id = card_statements.payment_method_id
      and public.is_household_member(p.household_id)
  ));
create policy card_statements_insert on public.card_statements for insert to authenticated
  with check (exists (
    select 1 from public.payment_methods p where p.id = card_statements.payment_method_id
      and p.type in ('credit', 'departmental') and public.is_household_member(p.household_id)
  ));
create policy card_statements_update on public.card_statements for update to authenticated
  using (exists (
    select 1 from public.payment_methods p where p.id = card_statements.payment_method_id
      and public.is_household_member(p.household_id)
  ));

create policy card_payments_select on public.card_payments for select to authenticated
  using (exists (
    select 1 from public.card_statements s where s.payment_method_id = card_payments.payment_method_id
      and s.closing_date = card_payments.closing_date
  ));
create policy card_payments_insert on public.card_payments for insert to authenticated
  with check (user_id = auth.uid() and exists (
    select 1 from public.card_statements s where s.payment_method_id = card_payments.payment_method_id
      and s.closing_date = card_payments.closing_date
  ));
create policy card_payments_update on public.card_payments for update to authenticated
  using (exists (
    select 1 from public.card_statements s where s.payment_method_id = card_payments.payment_method_id
      and s.closing_date = card_payments.closing_date
  ));
create policy card_payments_delete on public.card_payments for delete to authenticated
  using (exists (
    select 1 from public.card_statements s where s.payment_method_id = card_payments.payment_method_id
      and s.closing_date = card_payments.closing_date
  ));

-- Si se reintenta un envío se conserva el mismo UUID y el mismo abono.
create function public.record_card_payment(
  p_id uuid, p_method uuid, p_closing date, p_due date,
  p_amount_due numeric, p_amount numeric, p_paid_on date
) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.card_statements(payment_method_id, closing_date, due_date, amount_due)
  values (p_method, p_closing, p_due, p_amount_due)
  on conflict (payment_method_id, closing_date) do nothing;

  insert into public.card_payments(id, payment_method_id, closing_date, amount, paid_on)
  values (p_id, p_method, p_closing, p_amount, p_paid_on)
  on conflict (id) do nothing;

  if not found and not exists (
    select 1 from public.card_payments p where p.id = p_id
      and p.payment_method_id = p_method and p.closing_date = p_closing
      and p.amount = p_amount and p.paid_on = p_paid_on and p.user_id = auth.uid()
  ) then
    raise exception 'El abono ya se registró con otros datos. Recarga la página.';
  end if;
end;
$$;
revoke execute on function public.record_card_payment(uuid, uuid, date, date, numeric, numeric, date)
  from public, anon;
grant execute on function public.record_card_payment(uuid, uuid, date, date, numeric, numeric, date)
  to authenticated;

-- Al fusionar dos métodos se conservan los abonos de ambos.
create or replace function public.join_household(p_code text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id      uuid := auth.uid();
  v_target       public.households%rowtype;
  v_current_id   uuid;
  v_member_count int;
  v_new_id       uuid;
  rec            record;
begin
  if v_user_id is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  select *
    into v_target
    from public.households
   where invite_code = upper(trim(p_code));

  if not found then
    raise exception 'Código de invitación inválido.';
  end if;

  if exists (
    select 1 from public.household_members
     where household_id = v_target.id and user_id = v_user_id
  ) then
    return v_target.id;
  end if;

  select household_id
    into v_current_id
    from public.household_members
   where user_id = v_user_id
   order by joined_at
   limit 1;

  if v_current_id is not null then
    select count(*)
      into v_member_count
      from public.household_members
     where household_id = v_current_id;

    if v_member_count > 1 then
      raise exception 'Ya compartes un espacio. Sal de él antes de unirte a otro.';
    end if;

    perform 1 from public.households where id in (v_current_id, v_target.id) order by id for update;
    perform public.merge_household_category_catalog(v_current_id, v_target.id);

    -- Se fusionan métodos por nombre y tipo cuando sus cortes confirmados no coinciden.
    for rec in
      select * from public.payment_methods where household_id = v_current_id
    loop
      select p.id
        into v_new_id
        from public.payment_methods p
       where p.household_id = v_target.id
         and lower(p.name) = lower(rec.name)
         and p.type = rec.type
         and not exists (
           select 1 from public.card_statements source
           join public.card_statements destination
             on date_trunc('month', destination.closing_date::timestamp)
              = date_trunc('month', source.closing_date::timestamp)
           where source.payment_method_id = rec.id and destination.payment_method_id = p.id
         )
       limit 1;

      if v_new_id is not null then
        update public.transactions
           set payment_method_id = v_new_id
         where payment_method_id = rec.id;
        update public.recurring_charges
           set payment_method_id = v_new_id
         where payment_method_id = rec.id;
        insert into public.card_statements(payment_method_id, closing_date, due_date, amount_due)
        select v_new_id, closing_date, due_date, amount_due
          from public.card_statements where payment_method_id = rec.id
        on conflict (payment_method_id, closing_date) do nothing;
        update public.card_payments set payment_method_id = v_new_id
         where payment_method_id = rec.id;
        delete from public.card_statements where payment_method_id = rec.id;
        delete from public.payment_methods where id = rec.id;
      else
        update public.payment_methods
           set household_id = v_target.id
         where id = rec.id;
      end if;
    end loop;

    update public.operations
       set household_id = v_target.id
     where household_id = v_current_id;

    update public.transactions
       set household_id = v_target.id
     where household_id = v_current_id;
    update public.recurring_charges
       set household_id = v_target.id
     where household_id = v_current_id;

    -- Presupuestos: si el hogar destino ya presupuestó la misma categoría
    -- y mes, se conserva el del destino para no violar la restricción única.
    delete from public.budgets b
     where b.household_id = v_current_id
       and exists (
         select 1
           from public.budgets t
          where t.household_id = v_target.id
            and t.category_id = b.category_id
            and t.month = b.month
       );

    -- Duplicados internos que pudieron aparecer al fusionar categorías.
    delete from public.budgets b
     using public.budgets d
     where b.household_id = v_current_id
       and d.household_id = v_current_id
       and b.category_id = d.category_id
       and b.month = d.month
       and b.id <> d.id
       and b.created_at < d.created_at;

    update public.budgets
       set household_id = v_target.id
     where household_id = v_current_id;

    -- El hogar personal queda vacío; al borrarlo se borra la membresía.
    delete from public.households where id = v_current_id;
  end if;

  insert into public.household_members (household_id, user_id, role)
  values (v_target.id, v_user_id, 'member');

  return v_target.id;
end;
$$;
notify pgrst, 'reload schema';
