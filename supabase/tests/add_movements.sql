-- Ejecutar en local. El segundo movimiento inválido debe revertir también el primero.
begin;
set local plpgsql.check_asserts = on;
do $$
declare
  author uuid := gen_random_uuid();
  home uuid;
  cash uuid := gen_random_uuid();
  first_id uuid := gen_random_uuid();
  second_id uuid := gen_random_uuid();
  batch jsonb;
begin
  insert into auth.users(id) values(author);
  select household_id into strict home from public.household_members where user_id=author;
  insert into public.payment_methods(id,user_id,household_id,name,type)
    values(cash,author,home,'Billetes','cash');
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',author::text,true);
  batch := jsonb_build_array(
    jsonb_build_object('id',first_id,'payment_method_id',cash,'amount',35.50,'date','2026-10-25',
      'type','expense','description','Pan','breakdown_status','not_required'),
    jsonb_build_object('id',second_id,'payment_method_id',cash,'amount',100,'date','2026-10-26',
      'type','income','merchant','Mercado','breakdown_status','not_required'));
  begin
    perform public.add_movements(home,jsonb_set(batch,'{1,payment_method_id}',to_jsonb(gen_random_uuid())));
    assert false, 'Debió rechazarse el segundo pago';
  exception when raise_exception then
    assert sqlerrm like 'Fila 2:%', sqlerrm;
  end;
  assert not exists(select from public.operations where id=first_id);
  perform public.add_movements(home,batch);
  perform public.add_movements(home,batch);
  set constraints all immediate;
  assert (select count(*)=2 and sum(amount)=135.50 from public.transactions where operation_id in (first_id,second_id));
  assert (select description='Pan' from public.operation_details where operation_id=first_id);
  assert (select type='income' and merchant='Mercado' from public.operations where id=second_id);
end;
$$;
rollback;
