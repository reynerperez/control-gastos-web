-- Supabase local. Usamos usuarios ficticios y revertimos incluso los borradores.
begin;
set local plpgsql.check_asserts = on;
do $$
declare
  author uuid := gen_random_uuid();
  other_user uuid := gen_random_uuid();
  partner uuid := gen_random_uuid();
  home uuid;
  other_home uuid;
  target uuid;
  cash uuid := gen_random_uuid();
  card uuid := gen_random_uuid();
  category uuid := gen_random_uuid();
  foreign_category uuid := gen_random_uuid();
  archived uuid := gen_random_uuid();
  income uuid := gen_random_uuid();
  expense uuid := gen_random_uuid();
  second_id uuid := gen_random_uuid();
  split uuid := gen_random_uuid();
  plan uuid := gen_random_uuid();
  ticket uuid := gen_random_uuid();
  body jsonb := '{"type":"expense","date":"2026-12-01","amount":10.25,"breakdown_status":"not_required","details":[{"description":"Pan","quantity":1,"unit_price":10.25}]}';
  payment jsonb;
  first_item jsonb;
  second_item jsonb;
  bad jsonb;
  draft uuid;
  snapshot jsonb;
begin
  insert into auth.users(id) values(author),(other_user),(partner);
  select household_id into strict home from public.household_members where user_id=author;
  select household_id into strict other_home from public.household_members where user_id=other_user;
  insert into public.household_members(household_id,user_id) values(home,partner);
  insert into public.payment_methods(id,user_id,household_id,name,type,closing_day)
    values(cash,author,home,'Efectivo','cash',null),(card,author,home,'Tarjeta','credit',12);
  insert into public.categories(id,user_id,household_id,name,type,archived)
    values(category,author,home,'Panadería','expense',false),
      (foreign_category,other_user,other_home,'Compras','expense',false),
      (archived,author,home,'Anterior','expense',true),(income,author,home,'Sueldo','income',false);
  assert not has_function_privilege('anon','public.create_mcp_proposal(uuid,jsonb)','execute');
  assert not has_table_privilege('anon','public.mcp_proposals','select');
  assert not has_table_privilege('authenticated','public.mcp_proposals','insert,update,delete,truncate');

  set local role authenticated;
  perform set_config('request.jwt.claim.sub',author::text,true);
  payment := jsonb_build_array(jsonb_build_object('payment_method_id',cash,'amount',10.25));
  perform public.save_operation(expense,home,body,payment);
  perform public.save_operation(second_id,home,body,payment);
  perform public.save_operation(split,home,body,jsonb_build_array(
    jsonb_build_object('payment_method_id',cash,'amount',5),
    jsonb_build_object('payment_method_id',card,'amount',5.25)));
  perform public.save_operation(plan,home,body,jsonb_build_array(jsonb_build_object(
    'payment_method_id',card,'amount',10.25,'purchase_type','installments',
    'installments_count',3,'installments_start_date','2026-12-12')));
  perform public.save_operation(ticket,home,body || '{"breakdown_status":"completed"}',payment);
  set constraints all immediate;
  first_item := jsonb_build_object('operation_id',expense,'expected_version',1,
    'description','Pan integral','evidence','Ticket, fila 1');
  second_item := jsonb_build_object('operation_id',second_id,'expected_version',1,
    'category_id',category,'evidence','Ticket, fila 2');

  for bad in select unnest(array[
    first_item, second_item || '{"expected_version":2}', second_item || '{"amount":12}',
    second_item || '{"approved":true}', second_item || '{"evidence":" "}',
    second_item || jsonb_build_object('category_id',foreign_category),
    second_item || jsonb_build_object('category_id',archived),
    second_item || jsonb_build_object('category_id',income),
    second_item || jsonb_build_object('operation_id',split),
    second_item || jsonb_build_object('operation_id',plan),
    second_item || jsonb_build_object('operation_id',ticket),
    (second_item - 'category_id') || '{"description":"Pan"}'
  ]) loop
    begin
      perform public.create_mcp_proposal(home,jsonb_build_array(first_item,bad));
      assert false, 'Se admitió una corrección inválida';
    exception when raise_exception then null; end;
  end loop;
  assert not exists(select from public.mcp_proposals);
  draft := public.create_mcp_proposal(home,jsonb_build_array(first_item,second_item));
  assert draft = public.create_mcp_proposal(home,jsonb_build_array(second_item,first_item));
  select changes into strict snapshot from public.mcp_proposals where id=draft and user_id=author
    and expires_at-created_at=interval '30 minutes';
  assert jsonb_array_length(snapshot)=2;
  assert snapshot @> '[{"before":{"description":"Pan"},"after":{"description":"Pan integral"},"amount_cents":1025}]';
  assert snapshot @> jsonb_build_array(jsonb_build_object('after',jsonb_build_object('category_id',category)));
  assert (select version=1 and amount=10.25 from public.operations where id=expense);
  assert (select description='Pan' and category_id is null from public.operation_details where operation_id=expense);
  assert (select category_id is null from public.operation_details where operation_id=second_id);
  perform set_config('request.jwt.claim.sub',partner::text,true);
  assert not exists(select from public.mcp_proposals where id=draft);
  perform set_config('request.jwt.claim.sub',other_user::text,true);
  assert not exists(select from public.mcp_proposals where id=draft);
  foreach target in array array[home, other_home] loop
    begin
      perform public.create_mcp_proposal(target,jsonb_build_array(first_item));
      assert false, 'Acceso entre hogares';
    exception when raise_exception then null; end;
  end loop;
  perform set_config('request.jwt.claim.sub',author::text,true);
  perform public.trash_operation(expense,1);
  begin
    perform public.create_mcp_proposal(home,
      jsonb_build_array(first_item || '{"expected_version":2}'));
    assert false, 'Gasto en papelera';
  exception when raise_exception then null; end;
  for i in 1..19 loop
    perform public.create_mcp_proposal(home,jsonb_build_array(second_item || jsonb_build_object('evidence','Fila ' || i)));
  end loop;
  begin
    perform public.create_mcp_proposal(home,jsonb_build_array(second_item));
    assert false, 'Se superó el límite de borradores';
  exception when raise_exception then null; end;
  reset role;
  update public.mcp_proposals set expires_at=now() where id=draft;
  set local role authenticated;
  assert not exists(select from public.mcp_proposals where id=draft);
  draft := public.create_mcp_proposal(home,jsonb_build_array(second_item));
  reset role;
  delete from public.household_members where household_id=home and user_id=author;
  assert not exists(select from public.mcp_proposals where id=draft);
end;
$$;
rollback;
