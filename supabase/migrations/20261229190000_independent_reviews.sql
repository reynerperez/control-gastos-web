-- La decisión se prepara y confirma en la misma sesión de la app.
-- CREATE OR REPLACE conserva los permisos de las funciones existentes.
create or replace function public.resolve_mcp_proposal(p_id uuid, p_household uuid, p_decision jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  draft public.mcp_proposals;
  sid uuid := (auth.jwt()->>'session_id')::uuid;
  item jsonb;
  original jsonb;
  op public.operations;
  detail public.operation_details;
  tx public.transactions;
  target uuid;
  label text;
  applied jsonb := '[]';
  receipt jsonb;
  selection jsonb := p_decision->'selection';
  discard boolean := p_decision = '{"action":"discard"}'::jsonb;
begin
  perform 1 from public.household_members where household_id=p_household and user_id=auth.uid() for share;
  if not found then raise exception 'No tienes acceso a este hogar.'; end if;
  select * into draft from public.mcp_proposals where id=p_id and household_id=p_household
    and user_id=auth.uid() for update;
  if not found or draft.resolved_at is not null or draft.expires_at<=clock_timestamp() then
    raise exception 'Esta propuesta ya no está disponible.';
  end if;
  if draft.review is null or (draft.review->>'at')::timestamptz < clock_timestamp()-interval '2 minutes'
    or draft.review->>'digest' is distinct from encode(sha256(convert_to(p_decision::text,'UTF8')),'hex')
    or (draft.review->>'session')::uuid is distinct from sid
    or not exists (select 1 from auth.sessions where id=sid and user_id=auth.uid()
      and oauth_client_id is null and (not_after is null or not_after>clock_timestamp())) then
    raise exception 'Vuelve a revisar la selección con tu sesión activa.';
  end if;
  if not discard then
    if p_decision->>'action' is distinct from 'apply' or p_decision - 'action' - 'selection' <> '{}'
      or jsonb_typeof(selection) is distinct from 'array' or jsonb_array_length(selection) not between 1 and 20
      or (select count(distinct value->>'operation_id') from jsonb_array_elements(selection))<>jsonb_array_length(selection) then
      raise exception 'Revisa la selección.';
    end if;

    -- Mismo orden y bloqueo que save_operation. Un conflicto revierte todo el lote.
    for item in select value from jsonb_array_elements(selection) order by value->>'operation_id' loop
      select value into original from jsonb_array_elements(draft.changes)
        where value->>'operation_id'=item->>'operation_id';
      if not found or item->'expected_version' is distinct from original->'expected_version'
        or item - array['operation_id','expected_version','description','category_id','category_name','previous_category_name','merchant'] <> '{}'
        or not (item ?& array['description','category_id','category_name','previous_category_name','merchant'])
        or jsonb_typeof(item->'description') not in ('string','null')
        or jsonb_typeof(item->'category_id') not in ('string','null')
        or (item->'description'=original#>'{before,description}' and item->'category_id'=original#>'{before,category_id}') then
        raise exception 'Revisa los campos seleccionados.';
      end if;
      label := item->>'description';
      target := (item->>'category_id')::uuid;
      if item->'category_id' is distinct from coalesce(to_jsonb(target),'null')
        or (target is null and item->>'category_name' is not null)
        or (original#>>'{before,category_id}' is null and item->>'previous_category_name' is not null) then
        raise exception 'Revisa la categoría.';
      end if;
      if label is distinct from original#>>'{before,description}' and
        (label is null or label<>btrim(label) or length(label) not between 1 and 160 or label ~ '[[:cntrl:]]') then
        raise exception 'Revisa el concepto.';
      end if;

      perform pg_advisory_xact_lock(hashtextextended(item->>'operation_id',0));
      select * into op from public.operations where id=(item->>'operation_id')::uuid
        and household_id=p_household and deleted_at is null and type='expense'
        and breakdown_status='not_required' and version=(original->>'expected_version')::bigint
        and date=(original->>'date')::date and amount*100=(original->>'amount_cents')::bigint
        and merchant is not distinct from item->>'merchant' for update;
      select * into tx from public.transactions where operation_id=op.id and household_id=p_household
        and id=(original->>'payment_id')::uuid and purchase_type='one_time' and amount=op.amount for update;
      select * into detail from public.operation_details where operation_id=op.id
        and id=(original->>'detail_id')::uuid and quantity=1 and unit_price=op.amount for update;
      if op.id is null or tx.id is null or detail.id is null
        or detail.description is distinct from original#>>'{before,description}'
        or detail.category_id is distinct from (original#>>'{before,category_id}')::uuid
        or exists(select 1 from public.transactions where operation_id=op.id and id<>tx.id)
        or exists(select 1 from public.operation_details where operation_id=op.id and id<>detail.id) then
        raise exception 'El gasto cambió. Revisa de nuevo la selección.';
      end if;
      if (detail.category_id is not null and not exists(select 1 from public.categories
          where id=detail.category_id and household_id=p_household and name=item->>'previous_category_name' for share))
        or (target is null and detail.category_id is not null)
        or (target is not null and not exists(select 1 from public.categories where id=target
          and household_id=p_household and type='expense' and name=item->>'category_name'
          and (not archived or id=detail.category_id) for share)) then
        raise exception 'La categoría cambió. Revisa la selección.';
      end if;
      perform public.save_operation(op.id,p_household,
        to_jsonb(op)||jsonb_build_object('details',jsonb_build_array(to_jsonb(detail)||
          jsonb_build_object('description',label,'category_id',target))),
        jsonb_build_array(to_jsonb(tx)),op.version);
      applied := applied || jsonb_build_array(item);
    end loop;
  end if;
  receipt := jsonb_build_object('status',case when discard then 'descartada' else 'aplicada' end,
    'applied',applied,'omitted',jsonb_array_length(draft.changes)-jsonb_array_length(applied));
  update public.mcp_proposals set resolved_at=clock_timestamp(), expires_at=now(),
    result=receipt, review=null where id=p_id and expires_at>clock_timestamp();
  if not found then raise exception 'La propuesta venció.'; end if;
  return receipt;
end;
$$;

create or replace function public.resolve_statement_review(p_id uuid,p_household uuid,p_decision jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  draft public.mcp_proposals;
  sid uuid := (auth.jwt()->>'session_id')::uuid;
  item jsonb;
  method uuid;
  closing date;
  payment jsonb;
  receipt jsonb;
  expense jsonb;
  op public.operations;
  tx public.transactions;
  detail public.operation_details;
  new_amount numeric;
  picked uuid[];
  dates text[];
  applied_cuts jsonb := '[]';
  applied_count int := 0;
  expense_count int := 0;
  delta bigint := 0;
begin
  perform 1 from public.household_members where household_id=p_household and user_id=auth.uid() for share;
  if not found then raise exception 'No tienes acceso a este hogar.'; end if;
  select * into draft from public.mcp_proposals where id=p_id and household_id=p_household and user_id=auth.uid() for update;
  if not found or draft.resolved_at is not null or draft.expires_at<=clock_timestamp()
    or jsonb_typeof(p_decision->'closing_dates') is distinct from 'array'
    or jsonb_typeof(p_decision->'expense_ids') is distinct from 'array'
    or (p_decision - 'expense_ids' - 'closing_dates') is distinct from jsonb_build_object('action','reconcile','selection',draft.changes)
    or exists(select from jsonb_array_elements(draft.changes) where value->>'kind' is distinct from 'statement')
    then raise exception 'Esta conciliación ya no está disponible o cambió.'; end if;
  if draft.review is null or (draft.review->>'at')::timestamptz < clock_timestamp()-interval '2 minutes'
    or draft.review->>'digest' is distinct from encode(sha256(convert_to(p_decision::text,'UTF8')),'hex')
    or (draft.review->>'session')::uuid is distinct from sid
    or not exists (select 1 from auth.sessions where id=sid and user_id=auth.uid()
      and oauth_client_id is null and (not_after is null or not_after>clock_timestamp())) then
    raise exception 'Vuelve a revisar la selección con tu sesión activa.';
  end if;
  dates := array(select jsonb_array_elements_text(p_decision->'closing_dates'));
  picked := array(select value::uuid from jsonb_array_elements_text(p_decision->'expense_ids'));
  if cardinality(dates)+cardinality(picked)=0
    or cardinality(dates)<>(select count(distinct d) from unnest(dates) d)
    or cardinality(picked)<>(select count(distinct e) from unnest(picked) e)
    or cardinality(dates)<>(select count(*) from jsonb_array_elements(draft.changes) c
      where c->>'closing_date'=any(dates))
    or cardinality(picked)<>(select count(*) from jsonb_array_elements(draft.changes) c,
      lateral jsonb_array_elements(c->'expenses') e where (e->>'operation_id')::uuid=any(picked))
    then raise exception 'Selecciona cortes o movimientos de esta propuesta sin repetirlos.'; end if;
  method := (draft.changes#>>'{0,payment_method_id}')::uuid;
  perform 1 from public.payment_methods where id=method and household_id=p_household for update;
  if not found then raise exception 'La tarjeta ya no está disponible.'; end if;
  if cardinality(dates)>0 then
    -- Serializar abonos solo cuando se actualizará algún corte.
    perform 1 from public.card_statements where payment_method_id=method and closing_date::text=any(dates)
      order by closing_date for update;
    perform 1 from public.card_payments where payment_method_id=method order by id for update;
  end if;
  for item in select value from jsonb_array_elements(draft.changes) loop
    closing := (item->>'closing_date')::date;
    if item->>'closing_date'=any(dates) then
      if item->'before' is distinct from public.statement_review_snapshot(p_household,method,closing)
        then raise exception 'Un corte o sus abonos cambiaron. Solicita una propuesta nueva.'; end if;
      update public.card_statements set amount_due=(item->>'amount_cents')::numeric/100,
        minimum_payment=(item->>'minimum_cents')::numeric/100,due_date=(item->>'due_date')::date
        where payment_method_id=method and closing_date=closing;
      delete from public.card_payments where payment_method_id=method and closing_date=closing
        and id in (select value::uuid from jsonb_array_elements_text(item->'remove_payment_ids'));
      for payment in select value from jsonb_array_elements(item->'add_payments') loop
        if exists(select from public.card_payments where payment_method_id=method
          and paid_on=(payment->>'paid_on')::date and amount*100=(payment->>'amount_cents')::bigint)
          then raise exception 'Ya existe un abono con esa fecha e importe.'; end if;
        insert into public.card_payments(payment_method_id,closing_date,amount,paid_on,user_id)
          values(method,closing,(payment->>'amount_cents')::numeric/100,(payment->>'paid_on')::date,auth.uid());
      end loop;
      applied_cuts := applied_cuts || jsonb_build_array(item-'expenses');
    end if;
    -- Un gasto se valida y aplica aunque se haya excluido su corte.
    for expense in select value from jsonb_array_elements(item->'expenses') loop
      expense_count:=expense_count+1;
      if not coalesce((expense->>'operation_id')::uuid=any(picked),false) then continue; end if;
      perform pg_advisory_xact_lock(hashtextextended(expense->>'operation_id',0));
      select * into op from public.operations where id=(expense->>'operation_id')::uuid and household_id=p_household for update;
      select * into tx from public.transactions where id=(expense#>>'{before,payment_id}')::uuid and operation_id=op.id for update;
      select * into detail from public.operation_details where id=(expense#>>'{before,detail_id}')::uuid and operation_id=op.id for update;
      if expense->'before' is distinct from public.statement_expense_snapshot(p_household,method,op.id)
        then raise exception 'Cambió un gasto. Solicita una conciliación nueva.'; end if;
      if expense->>'category_id' is not null and not exists(select from public.categories
        where id=(expense->>'category_id')::uuid and household_id=p_household and name=expense->>'category_name'
        and type='expense' and (not archived or id=detail.category_id) for share)
        then raise exception 'La categoría cambió.'; end if;
      new_amount:=(expense->>'amount_cents')::numeric/100;
      perform public.save_operation(op.id,p_household,to_jsonb(op)||jsonb_build_object(
        'date',expense->>'date','amount',new_amount,'details',jsonb_build_array(to_jsonb(detail)||
        jsonb_build_object('unit_price',new_amount,'description',expense->>'description','category_id',expense->>'category_id'))),
        jsonb_build_array(to_jsonb(tx)||jsonb_build_object('amount',new_amount)),op.version);
      delta:=delta+(expense->>'amount_cents')::bigint-(expense#>>'{before,amount_cents}')::bigint;
      applied_count:=applied_count+1;
    end loop;
  end loop;
  if applied_count<>cardinality(picked) then raise exception 'Revisa los gastos elegidos.'; end if;
  receipt := jsonb_build_object('status','aplicada','applied',applied_cuts,'closing_dates',dates,
    'expense_ids',picked,'expense_delta_cents',delta,
    'omitted',expense_count-applied_count+jsonb_array_length(draft.changes)-cardinality(dates));
  update public.mcp_proposals set resolved_at=clock_timestamp(),expires_at=now(),result=receipt,review=null
    where id=p_id and expires_at>clock_timestamp();
  if not found then raise exception 'La propuesta venció.'; end if;
  return receipt;
end;
$$;
