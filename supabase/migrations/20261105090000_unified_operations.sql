-- Modelo único: operación, conceptos y movimientos por medio de pago.
create table public.operations (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id),
  amount numeric(12,2) not null check (amount > 0),
  type text not null check (type in ('expense', 'income')),
  date date not null default current_date,
  merchant text,
  note text,
  latitude double precision,
  longitude double precision,
  breakdown_status text not null check (breakdown_status in ('pending','completed')),
  version bigint not null default 1,
  created_at timestamptz not null default now(),
  unique (household_id, id)
);
create table public.operation_details (
  id uuid primary key default gen_random_uuid(),
  operation_id uuid not null references public.operations(id) on delete cascade,
  category_id uuid references public.categories(id) on delete set null,
  description text,
  quantity numeric(12,2) not null default 1 check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price > 0),
  created_at timestamptz not null default now()
);
alter table public.transactions add column operation_id uuid;

-- Se conservan los identificadores y los planes al migrar datos anteriores.
insert into public.operations(id, household_id, user_id, amount, type, date, merchant,
  note, latitude, longitude, breakdown_status, created_at)
select t.id, t.household_id, t.user_id, t.amount, t.type, t.date, t.merchant,
  t.note, t.latitude, t.longitude, t.breakdown_status, t.created_at
from public.transactions t where t.purchase_id is null;
insert into public.operations(id, household_id, user_id, amount, type, date, merchant,
  note, latitude, longitude, breakdown_status, created_at)
select p.id, p.household_id, t.user_id, p.amount, 'expense', t.date, p.merchant,
  t.note, t.latitude, t.longitude, p.breakdown_status, t.created_at
from public.purchases p
cross join lateral (select * from public.transactions x where x.purchase_id=p.id order by created_at,id limit 1) t;
insert into public.operation_details(id, operation_id, category_id, description, quantity, unit_price, created_at)
select d.id, d.transaction_id, d.category_id, d.description, d.quantity, d.unit_price, d.created_at
from public.transaction_details d join public.transactions t on t.id=d.transaction_id
where t.purchase_id is null;
insert into public.operation_details(id, operation_id, category_id, description, unit_price)
select id, purchase_id, category_id, description, amount from public.purchase_details;
-- Un ticket pendiente sin productos conserva un concepto general editable.
insert into public.operation_details(operation_id, description, unit_price)
select o.id, o.note, o.amount from public.operations o
where not exists (select 1 from public.operation_details d where d.operation_id=o.id);
update public.transactions set operation_id=coalesce(purchase_id,id);

-- El prototipo anterior se sustituye por una única ruta de escritura.
drop function public.create_split_purchase(uuid,jsonb,jsonb);
drop function public.save_purchase_breakdown(uuid,jsonb,boolean,text);
drop policy split_charges_insert on public.transactions;
drop policy split_charges_update on public.transactions;
drop policy split_charges_delete on public.transactions;
alter table public.transactions drop constraint transactions_msi_is_expense_check;
alter table public.transactions drop column purchase_id;
drop table public.purchase_details;
drop table public.purchases;
drop table public.transaction_details;
alter table public.transactions
  alter column operation_id set not null,
  add foreign key (household_id,operation_id) references public.operations(household_id,id)
    on update cascade on delete cascade,
  drop column type,
  drop column breakdown_status,
  drop column merchant,
  drop column note,
  drop column date,
  drop column latitude,
  drop column longitude;
create index operations_household_date_idx on public.operations(household_id,date);
create index operation_details_operation_idx on public.operation_details(operation_id);
create index operation_details_category_idx on public.operation_details(category_id,operation_id);
create index transactions_operation_idx on public.transactions(operation_id);

alter table public.operations enable row level security;
alter table public.operation_details enable row level security;
create policy operations_select on public.operations for select to authenticated
  using (public.is_household_member(household_id));
create policy operation_details_select on public.operation_details for select to authenticated
  using (exists(select 1 from public.operations o where o.id=operation_id));
grant select on public.operations,public.operation_details to authenticated;
revoke insert,update,delete on public.operations,public.operation_details,public.transactions from authenticated,anon;

-- Todas las escrituras de conceptos/cargos bloquean primero la cabecera.
create function public.lock_operation() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.operations where id=case when tg_op='DELETE' then old.operation_id else new.operation_id end for update;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
create trigger operation_details_lock before insert or update or delete on public.operation_details
  for each row execute function public.lock_operation();
create trigger transactions_operation_lock before insert or update or delete on public.transactions
  for each row execute function public.lock_operation();

create function public.validate_operation() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  target uuid;
  op public.operations;
  paid numeric;
  detailed numeric;
begin
  if tg_table_name='operations' then
    target := case when tg_op='DELETE' then old.id else new.id end;
  else
    target := case when tg_op='DELETE' then old.operation_id else new.operation_id end;
  end if;
  select * into op from public.operations where id=target for update;
  if not found then return null; end if;
  select coalesce(sum(amount),0) into paid from public.transactions where operation_id=target;
  select coalesce(sum(round(quantity*unit_price,2)),0) into detailed from public.operation_details where operation_id=target;
  if paid<>op.amount then raise exception 'Los pagos deben sumar el total de la operación.'; end if;
  if detailed>op.amount or (op.breakdown_status='completed' and detailed<>op.amount) then
    raise exception 'Los conceptos deben cuadrar con el total antes de finalizar el desglose.';
  end if;
  if exists(select 1 from public.operation_details d join public.categories c on c.id=d.category_id
    where d.operation_id=target and (c.household_id<>op.household_id or c.type<>op.type)) then
    raise exception 'La categoría no corresponde al tipo de operación o al espacio compartido.';
  end if;
  if exists(select 1 from public.transactions t left join public.payment_methods p on p.id=t.payment_method_id
    where t.operation_id=target and (t.household_id<>op.household_id or
      (p.id is not null and p.household_id<>op.household_id) or
      (t.purchase_type='installments' and (op.type<>'expense' or p.type not in ('credit','departmental'))))) then
    raise exception 'Revisa los medios de pago y el financiamiento de la operación.';
  end if;
  return null;
end;
$$;
create constraint trigger operations_validate after insert or update on public.operations
  deferrable initially deferred for each row execute function public.validate_operation();
create constraint trigger details_validate after insert or update or delete on public.operation_details
  deferrable initially deferred for each row execute function public.validate_operation();
create constraint trigger charges_validate after insert or update or delete on public.transactions
  deferrable initially deferred for each row execute function public.validate_operation();

create function public.save_operation(p_id uuid, p_household uuid, p_data jsonb,
  p_payments jsonb, p_expected_version bigint default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  op public.operations;
  payment record;
  tx public.transactions;
  seen uuid[] := '{}';
  total numeric := (p_data->>'amount')::numeric;
  details jsonb := p_data->'details';
  op_type text := p_data->>'type';
begin
  if auth.uid() is null or not public.is_household_member(p_household) then
    raise exception 'No tienes acceso a este espacio compartido.';
  end if;
  -- Serializa también reintentos de una misma alta antes de que exista la fila.
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  select * into op from public.operations where id=p_id for update;
  if found then
    if op.household_id<>p_household then raise exception 'No tienes acceso a esta operación.'; end if;
    if p_expected_version is null then return p_id; end if;
    if op.version<>p_expected_version then raise exception 'La operación cambió. Recarga y vuelve a intentarlo.'; end if;
  elsif p_expected_version is not null then
    raise exception 'La operación ya no existe. Recarga la página.';
  end if;
  if total is null or total<=0 or total<>round(total,2) or total='NaN'::numeric
    or op_type not in ('income','expense') then raise exception 'Revisa el importe y el tipo de operación.'; end if;
  if jsonb_typeof(p_payments)<>'array' or jsonb_array_length(p_payments)<1
    or jsonb_array_length(p_payments)>20 then raise exception 'Agrega al menos un medio de pago.'; end if;
  if exists(select 1 from jsonb_to_recordset(p_payments) x(amount numeric, payment_method_id uuid)
    where x.amount is null or x.amount<=0 or x.amount<>round(x.amount,2) or x.amount='NaN'::numeric
    or not exists(select 1 from public.payment_methods m where m.id=x.payment_method_id and m.household_id=p_household)) then
    raise exception 'Revisa el importe y el medio de cada pago.';
  end if;
  if (select sum(x.amount) from jsonb_to_recordset(p_payments) x(amount numeric))<>total then
    raise exception 'Los pagos deben sumar el total de la operación.';
  end if;
  if (select count(*)<>count(distinct x.payment_method_id) from jsonb_to_recordset(p_payments) x(payment_method_id uuid)) then
    raise exception 'Usa cada medio de pago una sola vez.';
  end if;
  if details is null or jsonb_typeof(details)<>'array' then raise exception 'Revisa los conceptos de la operación.'; end if;
  if exists(select 1 from jsonb_to_recordset(details) d(quantity numeric, unit_price numeric)
    where d.quantity is null or d.quantity<=0 or d.unit_price is null or d.unit_price<=0
      or d.unit_price<>round(d.unit_price,2) or d.quantity<>round(d.quantity,2)
      or d.quantity='NaN'::numeric or d.unit_price='NaN'::numeric) then
    raise exception 'Los conceptos deben tener cantidades e importes positivos con hasta dos decimales.';
  end if;
  if op.id is null then
    insert into public.operations(id,household_id,user_id,amount,type,date,merchant,note,latitude,longitude,breakdown_status)
    values(p_id,p_household,auth.uid(),total,op_type,(p_data->>'date')::date,
      nullif(btrim(p_data->>'merchant'),''),p_data->>'note',
      (p_data->>'latitude')::double precision,(p_data->>'longitude')::double precision,p_data->>'breakdown_status');
  else
    update public.operations set amount=total,type=op_type,date=(p_data->>'date')::date,
      merchant=nullif(btrim(p_data->>'merchant'),''),note=p_data->>'note',
      breakdown_status=p_data->>'breakdown_status', version=version+1 where id=p_id;
  end if;
  for payment in select * from jsonb_to_recordset(p_payments) x(id uuid,amount numeric,payment_method_id uuid,
    purchase_type text,installments_count int,installments_start_date date)
  loop
    tx := null;
    if payment.id is not null then
      select * into tx from public.transactions where id=payment.id and operation_id=p_id;
      if not found or payment.id=any(seen) then raise exception 'El movimiento ya no pertenece a esta operación.'; end if;
    end if;
    -- Un plan existente conserva importe, tarjeta y calendario para proteger el historial.
    if tx.purchase_type='installments' and (payment.amount<>tx.amount
      or payment.payment_method_id is distinct from tx.payment_method_id
      or payment.purchase_type is distinct from tx.purchase_type
      or payment.installments_count is distinct from tx.installments_count
      or payment.installments_start_date is distinct from tx.installments_start_date
      or (p_data->>'date')::date<>op.date) then
      raise exception 'El cargo a MSI conserva su importe, tarjeta y calendario.';
    end if;
    if payment.id is null then
      insert into public.transactions(operation_id,household_id,user_id,amount,payment_method_id,
        purchase_type,installments_count,installments_start_date)
      values(p_id,p_household,auth.uid(),payment.amount,payment.payment_method_id,
        coalesce(payment.purchase_type,'one_time'),payment.installments_count,payment.installments_start_date)
      returning * into tx;
    else
      update public.transactions set amount=payment.amount,payment_method_id=payment.payment_method_id,
        purchase_type=coalesce(payment.purchase_type,'one_time'),installments_count=payment.installments_count,
        installments_start_date=payment.installments_start_date where id=payment.id returning * into tx;
    end if;
    seen:=array_append(seen,tx.id);
  end loop;
  if exists(select 1 from public.transactions where operation_id=p_id and not(id=any(seen)) and purchase_type='installments') then
    raise exception 'Para eliminar un plan a MSI, elimina la operación completa.';
  end if;
  delete from public.transactions where operation_id=p_id and not(id=any(seen));
  delete from public.operation_details where operation_id=p_id;
  insert into public.operation_details(operation_id,category_id,description,quantity,unit_price)
    select p_id,d.category_id,d.description,d.quantity,d.unit_price from jsonb_to_recordset(details)
      d(category_id uuid,description text,quantity numeric,unit_price numeric);
  return p_id;
end;
$$;

create function public.delete_operation(p_id uuid,p_expected_version bigint)
returns void language plpgsql security definer set search_path='' as $$
declare op public.operations;
begin
  select * into op from public.operations where id=p_id for update;
  if not found then return; end if;
  if auth.uid() is null or not public.is_household_member(op.household_id) then raise exception 'No tienes acceso a esta operación.'; end if;
  if op.version<>p_expected_version then raise exception 'La operación cambió. Recarga antes de eliminarla.'; end if;
  delete from public.operations where id=p_id;
end;
$$;

create function public.settle_operation_installments(p_transaction uuid)
returns void language plpgsql security definer set search_path='' as $$
declare target uuid;
begin
  select operation_id into target from public.transactions where id=p_transaction;
  perform 1 from public.operations where id=target and public.is_household_member(household_id) for update;
  if not found or auth.uid() is null then raise exception 'No tienes acceso a este movimiento.'; end if;
  update public.transactions set installments_paid=installments_count,installments_settled_at=now()
    where id=p_transaction and purchase_type='installments';
  if not found then raise exception 'Este movimiento no tiene un plan de MSI.'; end if;
  update public.operations set version=version+1 where id=target;
end;
$$;
revoke all on function public.save_operation(uuid,uuid,jsonb,jsonb,bigint) from public,anon;
revoke all on function public.delete_operation(uuid,bigint) from public,anon;
revoke all on function public.settle_operation_installments(uuid) from public,anon;
grant execute on function public.save_operation(uuid,uuid,jsonb,jsonb,bigint),
  public.delete_operation(uuid,bigint),public.settle_operation_installments(uuid) to authenticated;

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

    -- Categorías: si el hogar destino ya tiene una con el mismo nombre y
    -- tipo, se reutiliza (así no se duplican las categorías por defecto).
    -- Antes de borrar la categoría vieja se reapuntan sus referencias.
    for rec in
      select * from public.categories where household_id = v_current_id
    loop
      select c.id
        into v_new_id
        from public.categories c
       where c.household_id = v_target.id
         and lower(c.name) = lower(rec.name)
         and c.type = rec.type
       limit 1;

      if v_new_id is not null then
        update public.operation_details
           set category_id = v_new_id
         where category_id = rec.id;
        update public.budgets
           set category_id = v_new_id
         where category_id = rec.id;
        update public.recurring_charges
           set category_id = v_new_id
         where category_id = rec.id;
        delete from public.categories where id = rec.id;
      else
        update public.categories
           set household_id = v_target.id
         where id = rec.id;
      end if;
    end loop;

    -- Métodos de pago: misma fusión por nombre (y tipo).
    for rec in
      select * from public.payment_methods where household_id = v_current_id
    loop
      select p.id
        into v_new_id
        from public.payment_methods p
       where p.household_id = v_target.id
         and lower(p.name) = lower(rec.name)
         and p.type = rec.type
       limit 1;

      if v_new_id is not null then
        update public.transactions
           set payment_method_id = v_new_id
         where payment_method_id = rec.id;
        update public.recurring_charges
           set payment_method_id = v_new_id
         where payment_method_id = rec.id;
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
-- Cada movimiento conserva un medio de pago. Los registros anteriores sin
-- especificar se identifican explícitamente antes de hacer el vínculo obligatorio.
insert into public.payment_methods(user_id,household_id,name,type,grace_days,grace_days_type)
select distinct on (t.household_id) t.user_id,t.household_id,'Medio anterior sin especificar','cash',20,'natural'
from public.transactions t where t.payment_method_id is null
and not exists(select 1 from public.payment_methods p where p.household_id=t.household_id and p.name='Medio anterior sin especificar');
update public.transactions t set payment_method_id=(select p.id from public.payment_methods p
  where p.household_id=t.household_id and p.name='Medio anterior sin especificar' order by p.created_at,p.id limit 1)
where t.payment_method_id is null;
alter table public.transactions
  alter column payment_method_id set not null,
  drop constraint transactions_payment_method_id_fkey,
  add foreign key (payment_method_id) references public.payment_methods(id)
    deferrable initially deferred;
notify pgrst, 'reload schema';
create index transactions_method_operation_idx on public.transactions(payment_method_id,operation_id);
