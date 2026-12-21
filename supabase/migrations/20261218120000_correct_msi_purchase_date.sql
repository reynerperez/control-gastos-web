-- Actualiza la fecha de compra y el primer corte del plan en la misma operación.
create or replace function public.save_operation(p_id uuid, p_household uuid, p_data jsonb,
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
  corrected_date date := (p_data->>'date')::date;
  closing_day integer;
  month_start date;
  next_month date;
  first_closing date;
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
    values(p_id,p_household,auth.uid(),total,op_type,corrected_date,
      nullif(btrim(p_data->>'merchant'),''),p_data->>'note',
      (p_data->>'latitude')::double precision,(p_data->>'longitude')::double precision,p_data->>'breakdown_status');
  else
    update public.operations set amount=total,type=op_type,date=corrected_date,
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
    -- El calendario solo cambia como consecuencia de corregir la fecha de compra.
    if tx.purchase_type='installments' and (payment.amount<>tx.amount
      or payment.payment_method_id is distinct from tx.payment_method_id
      or payment.purchase_type is distinct from tx.purchase_type
      or payment.installments_count is distinct from tx.installments_count
      or payment.installments_start_date is distinct from tx.installments_start_date) then
      raise exception 'El cargo a MSI conserva su importe, tarjeta y plazo.';
    end if;

    if tx.purchase_type = 'installments' and corrected_date <> op.date then
      if not isfinite(corrected_date) then
        raise exception 'Revisa la fecha de compra.';
      end if;
      select m.closing_day into closing_day from public.payment_methods m
        where m.id = tx.payment_method_id;
      if closing_day is null then
        raise exception 'Configura el corte de la tarjeta para recalcular sus parcialidades.';
      end if;

      -- La fecha de corte pertenece al mismo ciclo, incluso en meses cortos.
      month_start := date_trunc('month', corrected_date::timestamp)::date;
      next_month := (month_start + interval '1 month')::date;
      first_closing := least(month_start + (closing_day - 1), next_month - 1);
      if corrected_date > first_closing then
        first_closing := least(next_month + (closing_day - 1), (next_month + interval '1 month')::date - 1);
      end if;
      payment.installments_start_date := first_closing;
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
