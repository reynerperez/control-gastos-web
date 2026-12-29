-- Hogar y sesiones ficticios. Verifica la decisión completa sin conservar cambios.
begin;
set local plpgsql.check_asserts = on;
do $$
declare
  author uuid := gen_random_uuid();
  stranger uuid := gen_random_uuid();
  home uuid;
  app uuid := gen_random_uuid();
  fresh uuid := gen_random_uuid();
  expense uuid := gen_random_uuid();
  card uuid := gen_random_uuid();
  wrong uuid := gen_random_uuid();
  token text;
  draft uuid;
  changes jsonb;
  decision jsonb;
  partial jsonb;
  receipt jsonb;
  claims jsonb;
  first_cut date := current_date - 50;
  last_cut date := current_date - 20;
begin
  insert into auth.users(id) values(author),(stranger);
  insert into auth.sessions(id,user_id,created_at) values(app,author,now()),(fresh,author,now());
  select household_id into strict home from public.household_members where user_id=author;
  insert into public.payment_methods(id,user_id,household_id,name,type,closing_day)
    values(card,author,home,'Prueba','credit',11);
  insert into public.card_statements(payment_method_id,closing_date,due_date,amount_due)
    values(card,first_cut,first_cut+20,50),(card,last_cut,last_cut+20,40);
  insert into public.card_payments(id,payment_method_id,closing_date,paid_on,amount,user_id)
    values(wrong,card,first_cut,last_cut,10,author);
  changes:=jsonb_build_array(
    jsonb_build_object('closing_date',first_cut,'due_date',first_cut+20,'amount_cents',10000,
      'minimum_cents',2000,'evidence','Corte anterior','remove_payment_ids',jsonb_build_array(wrong),
      'add_payments',jsonb_build_array(jsonb_build_object('paid_on',first_cut+1,'amount_cents',3000))),
    jsonb_build_object('closing_date',last_cut,'due_date',last_cut+20,'amount_cents',12055,
      'minimum_cents',1200,'evidence','Segundo corte','observed_remaining_cents',8000,
      'add_payments',jsonb_build_array(jsonb_build_object('paid_on',last_cut+1,'amount_cents',4000))));
  assert not has_function_privilege('anon','public.resolve_statement_review(uuid,uuid,jsonb)','execute');
  assert not has_function_privilege('authenticated','public.mcp_statement_draft(uuid,jsonb)','execute');
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',author::text,true);
  perform public.save_operation(expense,home,jsonb_build_object('date',last_cut,'merchant','Prueba','amount',25,'type','expense',
    'breakdown_status','not_required','details','[{"quantity":1,"unit_price":25}]'::jsonb),
    jsonb_build_array(jsonb_build_object('payment_method_id',card,'amount',25)));
  changes:=jsonb_set(changes,'{1,expenses}',jsonb_build_array(jsonb_build_object('operation_id',expense,
    'expected_version',1,'date',last_cut-1,'amount_cents',2025,'description','Corregido','evidence','Comprobante')));
  perform set_config('request.jwt.claim.sub',stranger::text,true);
  token:=public.issue_mcp_key(true);
  perform set_config('request.headers',jsonb_build_object('x-mcp-key',token)::text,true);
  set local role anon;
  begin
    perform public.mcp_statement_draft(card,changes);
    assert false,'Tarjeta ajena';
  exception when raise_exception then null; end;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',author::text,true);
  token:=public.issue_mcp_key(false);
  perform set_config('request.headers',jsonb_build_object('x-mcp-key',token)::text,true);
  set local role anon;
  begin
    perform public.mcp_statement_draft(card,changes);
    assert false,'Clave de solo lectura';
  exception when raise_exception then null; end;
  set local role authenticated;
  token:=public.issue_mcp_key(true);
  perform set_config('request.headers',jsonb_build_object('x-mcp-key',token)::text,true);
  set local role anon;
  perform set_config('request.jwt.claim.sub','',true);
  begin
    perform public.mcp_statement_draft(card,jsonb_set(changes,'{0,minimum_cents}','12345'));
    assert false,'Mínimo fuera de rango';
  exception when raise_exception then null; end;
  draft:=public.mcp_statement_draft(card,changes);
  assert draft=public.mcp_statement_draft(card,changes);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',author::text,true);
  claims:=jsonb_build_object('session_id',app,'amr','[{"method":"password"}]'::jsonb);
  perform set_config('request.jwt.claims',claims::text,true);
  select jsonb_build_object('action','reconcile','selection',p.changes,
    'closing_dates',jsonb_build_array(first_cut,last_cut),'expense_ids',jsonb_build_array(expense)) into strict decision
    from public.mcp_proposals p where p.id=draft;
  perform public.prepare_mcp_review(draft,home,decision);
  perform set_config('request.jwt.claims',(claims||jsonb_build_object('session_id',fresh))::text,true);
  begin
    perform public.resolve_statement_review(draft,home,decision);
    assert false,'Se permitió otra sesión';
  exception when raise_exception then null; end;
  perform set_config('request.jwt.claims',claims::text,true);
  for partial in select unnest(array[
    decision-'closing_dates',
    decision||'{"closing_dates":[],"expense_ids":[]}',
    decision||jsonb_build_object('closing_dates',jsonb_build_array(first_cut,first_cut)),
    decision||jsonb_build_object('closing_dates',jsonb_build_array(current_date)),
    decision||jsonb_build_object('expense_ids',jsonb_build_array(gen_random_uuid())),
    decision||jsonb_build_object('expense_ids',jsonb_build_array(expense,expense))
  ]) loop
    perform public.prepare_mcp_review(draft,home,partial);
    begin
      perform public.resolve_statement_review(draft,home,partial);
      assert false,'Se admitió una selección inválida';
    exception when raise_exception then null; end;
  end loop;
  -- Se revierte cada ensayo para probar la misma propuesta desde su estado original.
  begin
    update public.card_statements set amount_due=41 where payment_method_id=card and closing_date=last_cut;
    partial:=decision||'{"closing_dates":[]}';
    perform public.prepare_mcp_review(draft,home,partial);
    receipt:=public.resolve_statement_review(draft,home,partial);
    assert receipt->'applied'='[]'::jsonb and receipt->>'omitted'='2';
    assert (select amount=20.25 from public.operations where id=expense);
    assert (select amount_due=41 from public.card_statements where payment_method_id=card and closing_date=last_cut);
    assert (select count(*)=1 and sum(amount)=10 from public.card_payments where payment_method_id=card);
    raise sqlstate 'Z0049';
  exception when sqlstate 'Z0049' then null; end;
  begin
    partial:=decision||jsonb_build_object('closing_dates',jsonb_build_array(first_cut),'expense_ids','[]'::jsonb);
    perform public.prepare_mcp_review(draft,home,partial);
    receipt:=public.resolve_statement_review(draft,home,partial);
    assert jsonb_array_length(receipt->'applied')=1 and receipt->>'omitted'='2';
    assert (select amount=25 from public.operations where id=expense);
    assert (select amount_due=40 from public.card_statements where payment_method_id=card and closing_date=last_cut);
    assert (select count(*)=1 and sum(amount)=30 from public.card_payments where payment_method_id=card);
    raise sqlstate 'Z0049';
  exception when sqlstate 'Z0049' then null; end;
  perform public.prepare_mcp_review(draft,home,decision);
  begin
    perform public.resolve_statement_review(draft,home,jsonb_set(decision,'{selection,0,amount_cents}','33'));
    assert false,'Se modificó la decisión';
  exception when raise_exception then null; end;
  update public.card_statements set amount_due=41 where payment_method_id=card and closing_date=last_cut;
  begin
    perform public.resolve_statement_review(draft,home,decision);
    assert false,'Faltó detectar el conflicto';
  exception when raise_exception then null; end;
  assert (select amount_due=50 from public.card_statements where payment_method_id=card and closing_date=first_cut);
  assert exists(select from public.card_payments where id=wrong);
  update public.card_statements set amount_due=40 where payment_method_id=card and closing_date=last_cut;
  assert public.resolve_statement_review(draft,home,decision)->>'status'='aplicada';
  assert (select amount=20.25 and date=last_cut-1 and version=2 from public.operations where id=expense);
  assert (select amount=20.25 from public.transactions where operation_id=expense);
  assert (select unit_price=20.25 and description='Corregido' from public.operation_details where operation_id=expense);
  assert not exists(select from public.card_payments where id=wrong);
  assert (select count(*)=2 and sum(amount)=70 from public.card_payments where payment_method_id=card);
  assert (select amount_due=120.55 and minimum_payment=12 from public.card_statements where payment_method_id=card and closing_date=last_cut);
  begin
    perform public.resolve_statement_review(draft,home,decision);
    assert false,'Se repitió el lote';
  exception when raise_exception then null; end;
end;
$$;
rollback;
