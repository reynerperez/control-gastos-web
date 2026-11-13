-- El concepto general y el desglose solicitado tienen estados distintos.
alter table public.operations drop constraint operations_breakdown_status_check;
alter table public.operations add constraint operations_breakdown_status_check
  check (breakdown_status in ('not_required','pending','completed'));
update public.operations o set breakdown_status='not_required',version=version+1
where breakdown_status='completed'
  and (select count(*) from public.operation_details d where d.operation_id=o.id)=1
  and exists(select 1 from public.operation_details d where d.operation_id=o.id and d.quantity=1 and d.unit_price=o.amount);
create or replace function public.validate_operation() returns trigger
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
  if detailed>op.amount or (op.breakdown_status<>'pending' and detailed<>op.amount) then
    raise exception 'Los conceptos deben cuadrar con el total antes de finalizar el desglose.';
  end if;
  if op.breakdown_status='not_required' and (select count(*) from public.operation_details where operation_id=target)>1 then
    raise exception 'Activa el desglose para guardar varios conceptos en la operación.';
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

notify pgrst, 'reload schema';
