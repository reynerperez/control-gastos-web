alter table public.card_statements
  add column minimum_payment numeric(12,2)
    check (minimum_payment between 0 and amount_due);

grant insert (minimum_payment), update (minimum_payment) on public.card_statements to authenticated;

-- El primer abono puede guardar el mínimo en la misma transacción.
-- Se conserva la firma anterior para los clientes que solo envían el importe del corte.
create function public.record_card_payment(
  p_id uuid, p_method uuid, p_closing date, p_due date,
  p_amount_due numeric, p_amount numeric, p_paid_on date, p_minimum_payment numeric
) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.card_statements(payment_method_id, closing_date, due_date, amount_due, minimum_payment)
  values (p_method, p_closing, p_due, p_amount_due, p_minimum_payment)
  on conflict (payment_method_id, closing_date) do nothing;

  if not found and not exists (
    select 1 from public.card_statements s
     where s.payment_method_id = p_method and s.closing_date = p_closing
       and s.minimum_payment is not distinct from p_minimum_payment
  ) and not exists (
    select 1 from public.card_payments p where p.id = p_id and p.user_id = auth.uid()
  ) then
    raise exception 'El corte ya se confirmó con otro pago mínimo. Recarga la página.';
  end if;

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
revoke execute on function public.record_card_payment(uuid, uuid, date, date, numeric, numeric, date, numeric)
  from public, anon;
grant execute on function public.record_card_payment(uuid, uuid, date, date, numeric, numeric, date, numeric)
  to authenticated;

-- Al fusionar métodos se conserva también el mínimo de cada corte.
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
        insert into public.card_statements(payment_method_id, closing_date, due_date, amount_due, minimum_payment)
        select v_new_id, closing_date, due_date, amount_due, minimum_payment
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
