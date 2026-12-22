-- Una sola transacción. save_operation valida el hogar y reconoce reintentos por UUID.
create function public.add_movements(p_household uuid, p_rows jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  item jsonb;
  position_in_batch integer := 0;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or p_rows = '[]'::jsonb then
    raise exception 'Agrega al menos un movimiento.';
  end if;
  for item in select value from jsonb_array_elements(p_rows) loop
    position_in_batch := position_in_batch + 1;
    begin
      perform public.save_operation((item->>'id')::uuid, p_household,
        item || jsonb_build_object('details', jsonb_build_array(jsonb_build_object(
          'category_id', item->'category_id', 'description', item->'description',
          'quantity', 1, 'unit_price', item->'amount'))),
        jsonb_build_array(jsonb_build_object('payment_method_id', item->'payment_method_id',
          'amount', item->'amount', 'purchase_type', 'one_time')));
    exception
      when raise_exception then
        raise exception 'Fila %: %', position_in_batch, sqlerrm;
      when data_exception or integrity_constraint_violation then
        raise exception 'Fila %: revisa los datos del movimiento.', position_in_batch;
    end;
  end loop;
end;
$$;
revoke all on function public.add_movements(uuid,jsonb) from public, anon;
grant execute on function public.add_movements(uuid,jsonb) to authenticated;
