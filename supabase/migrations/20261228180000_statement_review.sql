-- El cliente delegado solo guarda propuestas. La app confirma todo el lote o nada.
create function public.statement_review_snapshot(p_home uuid, p_method uuid, p_date date)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('name',m.name,'amount_cents',(s.amount_due*100)::bigint,
    'minimum_cents',(s.minimum_payment*100)::bigint,'due_date',s.due_date,
    'payments',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'paid_on',p.paid_on,
      'amount_cents',(p.amount*100)::bigint) order by p.paid_on,p.id)
      from public.card_payments p where p.payment_method_id=m.id and p.closing_date=p_date),'[]'))
  from public.card_statements s join public.payment_methods m on m.id=s.payment_method_id
  where m.household_id=p_home and m.type in ('credit','departmental')
    and m.id=p_method and s.closing_date=p_date
$$;
revoke all on function public.statement_review_snapshot(uuid,uuid,date) from public,anon,authenticated;

-- Solo un gasto simple, con un único pago de la misma tarjeta y un único concepto.
create function public.statement_expense_snapshot(p_home uuid,p_method uuid,p_op uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('merchant',o.merchant,'version',o.version,'date',o.date,
    'amount_cents',(o.amount*100)::bigint,'description',d.description,'category_id',d.category_id,
    'category_name',c.name,'payment_id',t.id,'detail_id',d.id)
  from public.operations o join public.transactions t on t.operation_id=o.id
    join public.operation_details d on d.operation_id=o.id
    left join public.categories c on c.id=d.category_id and c.household_id=p_home
  where o.id=p_op and o.household_id=p_home and o.deleted_at is null and o.type='expense'
    and o.breakdown_status='not_required' and t.household_id=p_home and t.payment_method_id=p_method
    and t.purchase_type='one_time' and t.amount=o.amount and d.quantity=1 and d.unit_price=o.amount
    and (d.category_id is null or c.id is not null)
    and not exists(select from public.transactions x where x.operation_id=o.id and x.id<>t.id)
    and not exists(select from public.operation_details x where x.operation_id=o.id and x.id<>d.id)
$$;
revoke all on function public.statement_expense_snapshot(uuid,uuid,uuid) from public,anon,authenticated;

create function public.mcp_statement_draft(p_method uuid,p_statements jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  member public.household_members := public.mcp_access(true);
  item jsonb;
  snapshot jsonb;
  batch jsonb := '[]';
  closing date;
  previous_date date;
  expense jsonb;
  original jsonb;
  expenses jsonb;
  op_id uuid;
  seen uuid[] := '{}';
  target uuid;
  label text;
  first_day date;
  due date;
  total bigint;
  minimum bigint;
  payment jsonb;
  additions jsonb;
  removed uuid[];
  suggestion uuid;
  today date := (now() at time zone 'America/Mexico_City')::date;
begin
  if jsonb_typeof(p_statements) is distinct from 'array' or jsonb_array_length(p_statements) not between 1 and 6
    or octet_length(p_statements::text)>30000 then raise exception 'Propón de uno a seis cortes.'; end if;
  for item in select value from jsonb_array_elements(p_statements) order by value->>'closing_date' loop
    if jsonb_typeof(item) is distinct from 'object' or item - array['closing_date','due_date','amount_cents',
      'minimum_cents','add_payments','remove_payment_ids','expenses','evidence','observed_remaining_cents'] <> '{}'
      or jsonb_typeof(item->'evidence') is distinct from 'string' or length(btrim(item->>'evidence')) not between 1 and 400
      or item->>'evidence' ~ '[[:cntrl:]]'
      or not coalesce(item->>'closing_date' ~ '^\d{4}-\d\d-\d\d$' and item->>'due_date' ~ '^\d{4}-\d\d-\d\d$',false)
      or not coalesce((item->'amount_cents')::text ~ '^\d{1,12}$' and (item->'minimum_cents')::text ~ '^\d{1,12}$',false)
      or (item ? 'observed_remaining_cents' and (item->'observed_remaining_cents')::text !~ '^\d{1,12}$')
      then raise exception 'Revisa fechas, evidencia e importes en centavos.'; end if;
    closing := (item->>'closing_date')::date;
    due := (item->>'due_date')::date;
    total := (item->>'amount_cents')::bigint;
    minimum := (item->>'minimum_cents')::bigint;
    snapshot := public.statement_review_snapshot(member.household_id,p_method,closing);
    if snapshot is null or closing>today or closing=previous_date or due<closing or minimum>total then
      raise exception 'Revisa la tarjeta, las fechas, el mínimo y los cortes confirmados.';
    end if;
    previous_date := closing;
    additions := coalesce(item->'add_payments','[]');
    removed := array(select value::uuid from jsonb_array_elements_text(coalesce(item->'remove_payment_ids','[]')));
    if jsonb_array_length(additions)>20 or cardinality(removed)>20 or
      cardinality(removed)<>(select count(*) from jsonb_array_elements(snapshot->'payments') where (value->>'id')::uuid=any(removed))
      then raise exception 'Revisa los abonos a retirar.'; end if;
    for payment in select value from jsonb_array_elements(additions) loop
      if jsonb_typeof(payment) is distinct from 'object' or payment - 'paid_on' - 'amount_cents' <> '{}'
        or not coalesce(payment->>'paid_on' ~ '^\d{4}-\d\d-\d\d$' and (payment->'amount_cents')::text ~ '^[1-9]\d{0,11}$',false)
        or (payment->>'paid_on')::date not between closing and today
        or (select count(*) from jsonb_array_elements(additions) where value=payment)>1
        or exists(select from public.card_payments where payment_method_id=p_method and not (id=any(removed))
          and paid_on=(payment->>'paid_on')::date and amount*100=(payment->>'amount_cents')::bigint)
        or exists(select from jsonb_array_elements(batch) b where b->'add_payments' @> jsonb_build_array(payment))
        then raise exception 'Revisa fechas, importes y posibles abonos duplicados.'; end if;
    end loop;
    if (select coalesce(sum((value->>'amount_cents')::bigint),0)
      from jsonb_array_elements((snapshot->'payments') || additions)
      where not coalesce((value->>'id')::uuid=any(removed),false)) > total
      then raise exception 'Los abonos superan el importe del corte.'; end if;
    expenses := '[]';
    select coalesce(max(closing_date)+1,(closing-interval '1 month')::date+1) into first_day
      from public.card_statements where payment_method_id=p_method and closing_date<closing;
    first_day:=greatest(first_day,closing-32);
    for expense in select value from jsonb_array_elements(coalesce(item->'expenses','[]')) loop
      op_id:=(expense->>'operation_id')::uuid;
      original:=public.statement_expense_snapshot(member.household_id,p_method,op_id);
      if original is null or op_id=any(seen) or cardinality(seen)>=12
        or expense - array['operation_id','expected_version','date','amount_cents','description','category_id','evidence'] <> '{}'
        or expense->'expected_version' is distinct from original->'version'
        or jsonb_typeof(expense->'evidence') is distinct from 'string'
        or length(btrim(expense->>'evidence')) not between 1 and 300 or expense->>'evidence' ~ '[[:cntrl:]]'
        or not coalesce(expense->>'date' ~ '^\d{4}-\d\d-\d\d$' and (expense->'amount_cents')::text ~ '^[1-9]\d{0,11}$',false)
        or (expense->>'date')::date not between first_day and closing
        or (original->>'date')::date not between first_day and closing
        or (expense ? 'description' and (jsonb_typeof(expense->'description') <> 'string'
          or length(btrim(expense->>'description')) not between 1 and 160 or expense->>'description' ~ '[[:cntrl:]]'))
        then raise exception 'Revisa el gasto simple, su fecha, la versión y el importe.'; end if;
      seen:=array_append(seen,op_id);
      target:=coalesce((expense->>'category_id')::uuid,(original->>'category_id')::uuid);
      label:=original->>'category_name';
      if target is distinct from (original->>'category_id')::uuid then
        select name into label from public.categories where id=target and household_id=member.household_id and not archived and type='expense';
        if not found then raise exception 'La categoría no está disponible.'; end if;
      end if;
      expenses:=expenses || jsonb_build_array(expense || jsonb_build_object('before',original,
        'operation_id',op_id,'description',coalesce(btrim(expense->>'description'),original->>'description'),
        'category_id',target,'category_name',label));
    end loop;
    batch := batch || jsonb_build_array(item || jsonb_build_object('kind','statement','payment_method_id',p_method,
      'before',snapshot,'expenses',expenses,'add_payments',additions,'remove_payment_ids',removed));
  end loop;
  if octet_length(batch::text)>60000 then raise exception 'Divide la conciliación en lotes más pequeños.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(member.user_id::text,46));
  select id into suggestion from public.mcp_proposals where user_id=member.user_id and household_id=member.household_id
    and expires_at>now() and changes=batch;
  if found then return suggestion; end if;
  if (select count(*) from public.mcp_proposals where user_id=member.user_id and household_id=member.household_id
    and expires_at>now())>=20 then raise exception 'Ya hay 20 propuestas vigentes.'; end if;
  insert into public.mcp_proposals(household_id,user_id,changes) values(member.household_id,member.user_id,batch)
    returning id into suggestion;
  return suggestion;
end;
$$;
revoke all on function public.mcp_statement_draft(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.mcp_statement_draft(uuid,jsonb) to anon;

-- La decisión incluye exactamente lo mostrado. El descarte usa resolve_mcp_proposal.
create function public.resolve_statement_review(p_id uuid,p_household uuid,p_decision jsonb)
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
  picked uuid[] := array(select value::uuid from jsonb_array_elements_text(coalesce(p_decision->'expense_ids','[]')));
  applied_count int := 0;
  expense_count int := 0;
  delta bigint := 0;
begin
  perform 1 from public.household_members where household_id=p_household and user_id=auth.uid() for share;
  if not found then raise exception 'No tienes acceso a este hogar.'; end if;
  select * into draft from public.mcp_proposals where id=p_id and household_id=p_household and user_id=auth.uid() for update;
  if not found or draft.resolved_at is not null or draft.expires_at<=clock_timestamp()
    or (p_decision - 'expense_ids') is distinct from jsonb_build_object('action','reconcile','selection',draft.changes)
    or exists(select from jsonb_array_elements(draft.changes) where value->>'kind' is distinct from 'statement')
    then raise exception 'Esta conciliación ya no está disponible o cambió.'; end if;
  if draft.review is null or (draft.review->>'at')::timestamptz < clock_timestamp()-interval '2 minutes'
    or draft.review->>'digest' is distinct from encode(sha256(convert_to(p_decision::text,'UTF8')),'hex')
    or not exists (select 1 from auth.sessions where id=(draft.review->>'session')::uuid and user_id=auth.uid())
    or not exists (select 1 from auth.sessions where id=sid and user_id=auth.uid() and oauth_client_id is null
      and id<>(draft.review->>'session')::uuid and created_at >= (draft.review->>'at')::timestamptz)
    or not (coalesce(auth.jwt()->'amr','[]') @> '[{"method":"password"}]') then
    raise exception 'Confirma de nuevo la selección con tu contraseña.';
  end if;
  method := (draft.changes#>>'{0,payment_method_id}')::uuid;
  perform 1 from public.payment_methods where id=method and household_id=p_household for update;
  if not found then raise exception 'La tarjeta ya no está disponible.'; end if;
  -- El bloqueo de los cortes también serializa altas por la clave foránea.
  perform 1 from public.card_statements where payment_method_id=method order by closing_date for update;
  perform 1 from public.card_payments where payment_method_id=method order by id for update;
  for item in select value from jsonb_array_elements(draft.changes) loop
    closing := (item->>'closing_date')::date;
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
  receipt := jsonb_build_object('status','aplicada','applied',(select jsonb_agg(c.value-'expenses' order by c.n)
    from jsonb_array_elements(draft.changes) with ordinality c(value,n)),
    'expense_ids',picked,'expense_delta_cents',delta,'omitted',expense_count-applied_count);
  update public.mcp_proposals set resolved_at=clock_timestamp(),expires_at=now(),result=receipt,review=null
    where id=p_id and expires_at>clock_timestamp();
  if not found then raise exception 'La propuesta venció.'; end if;
  return receipt;
end;
$$;
revoke all on function public.resolve_statement_review(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.resolve_statement_review(uuid,uuid,jsonb) to authenticated;
