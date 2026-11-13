create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  merchant text,
  breakdown_status text not null default 'pending'
    check (breakdown_status in ('pending', 'completed')),
  unique (household_id, id)
);

create table public.purchase_details (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  category_id uuid references public.categories(id) on delete set null,
  description text,
  amount numeric(12,2) not null check (amount > 0)
);

alter table public.transactions add column purchase_id uuid;
alter table public.transactions add foreign key (household_id, purchase_id)
  references public.purchases(household_id, id) on delete cascade;
create index on public.transactions(purchase_id) where purchase_id is not null;
create index on public.purchase_details(purchase_id);

alter table public.purchases enable row level security;
alter table public.purchase_details enable row level security;
create policy purchases_select on public.purchases for select to authenticated
  using (public.is_household_member(household_id));
create policy purchase_details_select on public.purchase_details for select to authenticated
  using (exists (select 1 from public.purchases p where p.id = purchase_id));
grant select on public.purchases, public.purchase_details to authenticated;

-- Los cargos de un ticket se escriben juntos mediante las funciones de compra.
create policy split_charges_insert on public.transactions as restrictive for insert to authenticated
  with check (purchase_id is null);
create policy split_charges_update on public.transactions as restrictive for update to authenticated
  using (purchase_id is null) with check (purchase_id is null);
create policy split_charges_delete on public.transactions as restrictive for delete to authenticated
  using (purchase_id is null);

create function public.create_split_purchase(p_household uuid, p_input jsonb, p_payments jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  purchase uuid;
  charge uuid;
  payment record;
  total numeric(12,2) := (p_input->>'amount')::numeric;
  category uuid := (p_input->>'category_id')::uuid;
begin
  if auth.uid() is null or not public.is_household_member(p_household) then
    raise exception 'No tienes acceso a esta compra.';
  end if;
  if category is not null and not exists (
    select 1 from public.categories c where c.id = category
      and c.household_id = p_household and c.type = 'expense'
  ) then
    raise exception 'Selecciona una categoría de gasto válida.';
  end if;
  if jsonb_array_length(p_payments) <> 2 or exists (
    select 1 from jsonb_to_recordset(p_payments) as x(method_id uuid, amount numeric)
    where x.amount is null or x.amount <= 0 or x.amount <> round(x.amount, 2)
      or not exists (select 1 from public.payment_methods m
        where m.id = x.method_id and m.household_id = p_household)
  ) or not exists (
    select 1 from jsonb_to_recordset(p_payments) as x(method_id uuid, amount numeric)
    having count(distinct x.method_id) = 2 and sum(x.amount) = total
  ) then
    raise exception 'Los dos pagos deben tener métodos distintos y sumar el total de la compra.';
  end if;

  insert into public.purchases(household_id, amount, merchant)
    values (p_household, total, p_input->>'merchant') returning id into purchase;

  for payment in select * from jsonb_to_recordset(p_payments) as x(method_id uuid, amount numeric)
  loop
    insert into public.transactions(
      user_id, household_id, purchase_id, amount, type, payment_method_id,
      date, merchant, note, latitude, longitude, breakdown_status
    ) values (
      auth.uid(), p_household, purchase, payment.amount, 'expense', payment.method_id,
      (p_input->>'date')::date, p_input->>'merchant', p_input->>'note',
      (p_input->>'latitude')::double precision, (p_input->>'longitude')::double precision, 'pending'
    ) returning id into charge;
    -- Categoría general para las vistas que suman por cargo.
    insert into public.transaction_details(transaction_id, category_id, description, unit_price)
      values (charge, category, p_input->>'description', payment.amount);
  end loop;
  return purchase;
end;
$$;

create function public.save_purchase_breakdown(p_purchase uuid, p_items jsonb, p_complete boolean, p_merchant text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  ticket public.purchases;
  assigned numeric;
begin
  select * into ticket from public.purchases
    where id = p_purchase and public.is_household_member(household_id)
    for update;
  if not found or auth.uid() is null then
    raise exception 'No tienes acceso a esta compra.';
  end if;
  select coalesce(sum(x.amount), 0) into assigned
    from jsonb_to_recordset(p_items) as x(amount numeric);
  if assigned > ticket.amount or (p_complete and (
    assigned <> ticket.amount or nullif(btrim(p_merchant), '') is null
  )) then
    raise exception 'El desglose completo debe cuadrar con el total del ticket e incluir el comercio.';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_items) as x(category_id uuid, amount numeric)
    where x.amount is null or x.amount <= 0 or x.amount <> round(x.amount, 2)
      or (x.category_id is not null and not exists (
        select 1 from public.categories c where c.id = x.category_id
          and c.household_id = ticket.household_id and c.type = 'expense'
      ))
  ) then
    raise exception 'Revisa los importes y las categorías del desglose.';
  end if;

  delete from public.purchase_details where purchase_id = p_purchase;
  insert into public.purchase_details(purchase_id, category_id, description, amount)
    select p_purchase, x.category_id, x.description, x.amount
    from jsonb_to_recordset(p_items) as x(category_id uuid, description text, amount numeric);
  update public.purchases set merchant = p_merchant,
    breakdown_status = case when p_complete then 'completed' else 'pending' end
    where id = p_purchase;
  update public.transactions set merchant = p_merchant,
    breakdown_status = case when p_complete then 'completed' else 'pending' end
    where purchase_id = p_purchase;
end;
$$;

revoke all on function public.create_split_purchase(uuid, jsonb, jsonb) from public, anon;
revoke all on function public.save_purchase_breakdown(uuid, jsonb, boolean, text) from public, anon;
grant execute on function public.create_split_purchase(uuid, jsonb, jsonb) to authenticated;
grant execute on function public.save_purchase_breakdown(uuid, jsonb, boolean, text) to authenticated;
