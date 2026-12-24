-- Prueba local reproducible con dos hogares. Todos los datos se revierten.
begin;
set local plpgsql.check_asserts = on;
do $$
declare
  author uuid := gen_random_uuid();
  stranger uuid := gen_random_uuid();
  home uuid;
  app uuid := gen_random_uuid();
  fresh uuid := gen_random_uuid();
  cash uuid := gen_random_uuid();
  category uuid := gen_random_uuid();
  first_id uuid := '11111111-1111-4111-8111-111111111111';
  second_id uuid := '22222222-2222-4222-8222-222222222222';
  draft uuid;
  token text;
  readonly_key text;
  body jsonb := '{"merchant":"Comercio","note":"Conservar","type":"expense","date":"2026-12-10","amount":15.25,
    "breakdown_status":"not_required","details":[{"description":"Pan","quantity":1,"unit_price":15.25}]}';
  payment jsonb;
  corrections jsonb;
  choice jsonb;
  decision jsonb;
  bad jsonb;
  receipt jsonb;
  claims jsonb;
  other_key text;
begin
  insert into auth.users(id) values(author),(stranger);
  insert into auth.sessions(id,user_id,created_at) values(app,author,now()),(fresh,author,now());
  select household_id into strict home from public.household_members where user_id=author;
  insert into public.payment_methods(id,user_id,household_id,name,type) values(cash,author,home,'Efectivo','cash');
  insert into public.categories(id,user_id,household_id,name,type) values(category,author,home,'Despensa','expense');
  assert not has_function_privilege('anon','public.prepare_mcp_review(uuid,uuid,jsonb)','execute');
  assert not has_function_privilege('anon','public.resolve_mcp_proposal(uuid,uuid,jsonb)','execute');
  assert not has_function_privilege('anon','public.issue_mcp_key(boolean)','execute');
  assert not has_function_privilege('anon','public.save_operation(uuid,uuid,jsonb,jsonb,bigint)','execute');
  assert not has_column_privilege('authenticated','public.mcp_proposals','review','select');
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',stranger::text,true);
  other_key := public.issue_mcp_key(true);
  perform set_config('request.jwt.claim.sub',author::text,true);
  claims := jsonb_build_object('session_id',app,'amr','[{"method":"password"}]'::jsonb);
  perform set_config('request.jwt.claims',claims::text,true);
  payment := jsonb_build_array(jsonb_build_object('payment_method_id',cash,'amount',15.25));
  perform public.save_operation(first_id,home,body,payment);
  perform public.save_operation(second_id,home,body,payment);
  corrections := (select jsonb_agg(jsonb_build_object('operation_id',id,'expected_version',1,
    'description','Integral','evidence','Ticket')) from public.operations where id in(first_id,second_id));
  readonly_key := public.issue_mcp_key(false);
  perform set_config('request.headers',jsonb_build_object('x-mcp-key',readonly_key)::text,true);
  set local role anon;
  perform set_config('request.jwt.claim.sub','',true);
  assert (select count(*)=2 from public.mcp_read('transactions'));
  begin
    perform public.mcp_draft(corrections);
    assert false, 'La clave de lectura creó una propuesta';
  exception when raise_exception then null; end;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',author::text,true);
  token := public.issue_mcp_key(true);
  set local role anon;
  perform set_config('request.jwt.claim.sub','',true);
  begin
    perform public.mcp_read('identity');
    assert false, 'Se reutilizó la clave sustituida';
  exception when raise_exception then null; end;
  perform set_config('request.headers',jsonb_build_object('x-mcp-key',token)::text,true);
  draft := public.mcp_draft(corrections);
  assert auth.uid() is null;
  assert (select count(*)=1 from public.mcp_read('proposal',draft));
  perform set_config('request.headers',jsonb_build_object('x-mcp-key',other_key)::text,true);
  assert not exists(select from public.mcp_read('operation',first_id));
  assert not exists(select from public.mcp_read('proposal',draft));
  perform set_config('request.headers',jsonb_build_object('x-mcp-key',token)::text,true);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',author::text,true);
  choice := jsonb_build_object('operation_id',first_id,'expected_version',1,'merchant','Comercio',
    'description','Pan ajustado','category_id',category,'category_name','Despensa','previous_category_name',null);
  decision := jsonb_build_object('action','apply','selection',jsonb_build_array(choice));
  perform public.prepare_mcp_review(draft,home,decision);
  begin
    perform public.resolve_mcp_proposal(draft,home,decision);
    assert false,'Se aceptó la sesión de lectura sin reautenticar';
  exception when raise_exception then null; end;
  perform set_config('request.jwt.claims',(claims||jsonb_build_object('session_id',fresh))::text,true);
  begin
    perform public.resolve_mcp_proposal(draft,home,decision);
    assert false,'Se aceptó una sesión previa a la revisión';
  exception when raise_exception then null; end;
  -- Para cada intento se simula el inicio de sesión posterior a la revisión.
  for bad in select unnest(array[
    '{"action":"apply","selection":[]}'::jsonb,
    jsonb_build_object('action','apply','selection',jsonb_build_array(choice,choice)),
    jsonb_build_object('action','apply','selection',jsonb_build_array(choice||'{"amount":99}')),
    jsonb_build_object('action','apply','selection',jsonb_build_array(choice||'{"category_name":"Otra"}')),
    jsonb_build_object('action','apply','selection',jsonb_build_array(choice||'{"expected_version":2}'))
  ]) loop
    perform set_config('request.jwt.claims',claims::text,true);
    perform public.prepare_mcp_review(draft,home,bad);
    reset role;
    update auth.sessions set created_at=clock_timestamp() where id=fresh;
    set local role authenticated;
    perform set_config('request.jwt.claims',(claims||jsonb_build_object('session_id',fresh))::text,true);
    begin
      perform public.resolve_mcp_proposal(draft,home,bad);
      assert false,'Se aceptó una selección inválida';
    exception when raise_exception then null; end;
  end loop;
  -- El segundo gasto cambia mientras se revisa el primero.
  bad := jsonb_build_object('action','apply','selection',jsonb_build_array(choice,
    choice||jsonb_build_object('operation_id',second_id)));
  perform set_config('request.jwt.claims',claims::text,true);
  perform public.prepare_mcp_review(draft,home,bad);
  perform public.trash_operation(second_id,1);
  reset role;
  update auth.sessions set created_at=clock_timestamp() where id=fresh;
  set local role authenticated;
  perform set_config('request.jwt.claims',(claims||jsonb_build_object('session_id',fresh))::text,true);
  begin
    perform public.resolve_mcp_proposal(draft,home,bad);
    assert false,'Se aceptó una versión desactualizada';
  exception when raise_exception then assert sqlerrm like 'El gasto cambió%'; end;
  assert (select version=1 from public.operations where id=first_id);
  assert (select description='Pan' from public.operation_details where operation_id=first_id);
  assert (select result is null from public.mcp_proposals where id=draft);

  perform set_config('request.jwt.claims',claims::text,true);
  perform public.prepare_mcp_review(draft,home,decision);
  reset role;
  update auth.sessions set created_at=clock_timestamp() where id=fresh;
  set local role authenticated;
  perform set_config('request.jwt.claims',(claims||jsonb_build_object('session_id',fresh))::text,true);
  begin
    perform public.resolve_mcp_proposal(draft,home,'{"action":"discard"}');
    assert false,'Se modificó la decisión tras la revisión';
  exception when raise_exception then null; end;
  receipt := public.resolve_mcp_proposal(draft,home,decision);
  assert receipt->>'status'='aplicada' and receipt->'applied'=decision->'selection' and receipt->>'omitted'='1';
  assert (select version=2 and amount=15.25 and note='Conservar' from public.operations where id=first_id);
  assert (select description='Pan ajustado' and category_id=category from public.operation_details where operation_id=first_id);
  assert (select result=receipt from public.mcp_proposals where id=draft);
  begin
    perform public.resolve_mcp_proposal(draft,home,decision);
    assert false,'Se volvió a aplicar la propuesta';
  exception when raise_exception then null; end;
  set local role anon;
  assert (select value->'result'=receipt from public.mcp_read('history') as x(value));
  draft := public.mcp_draft(jsonb_build_array(jsonb_build_object('operation_id',first_id,
    'expected_version',2,'description','Integral','evidence','Otro ticket')));
  set local role authenticated;
  perform set_config('request.jwt.claims',claims::text,true);
  perform public.prepare_mcp_review(draft,home,'{"action":"discard"}');
  reset role;
  update auth.sessions set created_at=clock_timestamp() where id=fresh;
  set local role authenticated;
  perform set_config('request.jwt.claims',(claims||jsonb_build_object('session_id',fresh))::text,true);
  assert public.resolve_mcp_proposal(draft,home,'{"action":"discard"}')->>'status'='descartada';
  assert (select version=2 from public.operations where id=first_id);
  set local role anon;
  assert (select count(*)=2 from public.mcp_read('history'));
  -- Un descarte libera la deduplicación. El nuevo borrador puede vencer durante el diálogo.
  draft := public.mcp_draft(jsonb_build_array(jsonb_build_object('operation_id',first_id,
    'expected_version',2,'description','Integral','evidence','Otro ticket')));
  set local role authenticated;
  perform set_config('request.jwt.claims',claims::text,true);
  perform public.prepare_mcp_review(draft,home,'{"action":"discard"}');
  reset role;
  update auth.sessions set created_at=clock_timestamp() where id=fresh;
  update public.mcp_proposals set expires_at=now() where id=draft;
  set local role authenticated;
  perform set_config('request.jwt.claims',(claims||jsonb_build_object('session_id',fresh))::text,true);
  begin
    perform public.resolve_mcp_proposal(draft,home,'{"action":"discard"}');
    assert false,'Se resolvió una propuesta vencida';
  exception when raise_exception then null; end;
  set local role anon;
  assert not exists(select from public.mcp_read('proposal',draft));
  perform public.revoke_mcp_key();
  begin
    perform public.mcp_read('history');
    assert false,'Se aceptó la clave revocada';
  exception when raise_exception then null; end;
  reset role;
  perform set_config('request.headers',jsonb_build_object('x-mcp-key',other_key)::text,true);
  set local role anon;
  assert (select count(*)=1 from public.mcp_read('identity'));
  reset role;
  delete from public.household_members where user_id=stranger;
  set local role anon;
  begin
    perform public.mcp_read('identity');
    assert false,'Se permitió leer después de abandonar el hogar';
  exception when raise_exception then null; end;
end;
$$;
rollback;
