-- Ejecutar solo en Supabase local. Los datos se revierten al finalizar.
begin;
set local plpgsql.check_asserts = on;
do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid();
  h uuid; cash uuid := gen_random_uuid(); debit uuid := gen_random_uuid();
  x uuid := gen_random_uuid(); y uuid := gen_random_uuid();
  body jsonb := '{"type":"expense","date":"2026-12-01","amount":10,"breakdown_status":"completed","details":[{"description":"Pan","quantity":1,"unit_price":10}]}';
  payments jsonb; card uuid := gen_random_uuid(); plan uuid;
  page1 uuid[]; page2 uuid[];
begin
  insert into auth.users(id) values(a),(b);
  select household_id into strict h from public.household_members where user_id=a;
  insert into public.payment_methods(id,user_id,household_id,name,type)
    values(cash,a,h,'Billetes','cash'),(debit,a,h,'Débito','debit');
  insert into public.payment_methods(id,user_id,household_id,name,type,closing_day)
    values(card,a,h,'Tarjeta','credit',15);
  payments := jsonb_build_array(jsonb_build_object('amount',6,'payment_method_id',cash),
                                jsonb_build_object('amount',4,'payment_method_id',debit));
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform public.save_operation(x,h,body,jsonb_set(payments,'{1}',jsonb_build_object(
    'amount',4,'payment_method_id',card,'purchase_type','installments',
    'installments_count',3,'installments_start_date','2026-12-15')));
  select id into strict plan from public.transactions where operation_id=x and purchase_type='installments';
  perform public.save_operation(y,h,body,payments);
  for i in 1..499 loop
    perform public.save_operation(gen_random_uuid(),h,body,payments);
  end loop;
  set constraints all immediate;
  set constraints all deferred;
  select array(select id from public.transactions order by created_at desc,id desc limit 1000),
         array(select id from public.transactions order by created_at desc,id desc offset 1000)
    into page1,page2;
  assert cardinality(page1)=1000 and cardinality(page2)=2 and not page1 && page2;
  insert into public.dismissed_duplicates values(h,x,y,1,1);
  assert (select count(*) from public.dismissed_duplicates)=1;
  perform set_config('request.jwt.claim.sub',b::text,true);
  assert not exists(select from public.dismissed_duplicates);
  delete from public.dismissed_duplicates where household_id=h;
  perform set_config('request.jwt.claim.sub',a::text,true);
  assert (select count(*) from public.dismissed_duplicates)=1;
  perform public.trash_operation(x,1);
  begin
    perform public.settle_operation_installments(plan);
    assert false, 'Liquidación desde la papelera';
  exception when raise_exception then null; end;
  assert not exists(select from public.dismissed_duplicates);
  assert not exists(select from public.transactions where operation_id=x);
  assert not exists(select from public.operation_details where operation_id=x);
  assert (select count(*) from public.trashed_operations(h))=1;
  perform set_config('request.jwt.claim.sub',b::text,true);
  assert not exists(select from public.operations);
  assert not exists(select from public.transactions);
  assert not exists(select from public.operation_details);
  assert not exists(select from public.trashed_operations(h));
  begin
    perform public.save_operation(gen_random_uuid(),h,body,payments);
    assert false, 'Escritura entre hogares';
  exception when raise_exception then null; end;
  begin
    perform public.restore_operation(x,2);
    assert false, 'Recuperación entre hogares';
  exception when raise_exception then null; end;
  perform set_config('request.jwt.claim.sub',a::text,true);
  begin
    perform public.restore_operation(x,1);
    assert false, 'Versión obsoleta';
  exception when raise_exception then null; end;
  perform public.restore_operation(x,2);
  assert (select count(*) from public.transactions where operation_id=x)=2;
  assert (select count(*) from public.operation_details where operation_id=x)=1;
  assert exists(select from public.transactions where id=plan and installments_count=3 and installments_settled_at is null);
  assert (select version from public.operations where id=x)=3;
  insert into public.dismissed_duplicates values(h,x,y,3,1);
  perform public.settle_operation_installments(plan);
  assert not exists(select from public.dismissed_duplicates);
  set constraints all immediate;
end;
$$;
rollback;
