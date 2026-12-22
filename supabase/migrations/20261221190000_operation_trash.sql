-- La cabecera conserva todos sus cargos y conceptos, incluso durante la recuperación.
alter table public.operations add column deleted_at timestamptz;
create index operations_trash on public.operations(household_id,deleted_at desc,id)
  where deleted_at is not null;
alter policy operations_select on public.operations using
  (deleted_at is null and public.is_household_member(household_id));
-- La política de conceptos ya exige una cabecera visible.
create policy transactions_active on public.transactions as restrictive for select to authenticated
  using (exists(select 1 from public.operations o where o.id=operation_id));

create function public.trashed_operations(p_household uuid)
returns table(id uuid, merchant text, amount numeric, date date, version bigint, deleted_at timestamptz)
language sql stable security definer set search_path='' as $$
  select o.id,o.merchant,o.amount,o.date,o.version,o.deleted_at from public.operations o
  where o.household_id=p_household and public.is_household_member(p_household)
    and o.deleted_at is not null;
$$;

create or replace function public.delete_operation(p_id uuid,p_expected_version bigint)
returns void language plpgsql security definer set search_path='' as $$
begin
  update public.operations set deleted_at=now(),version=version+1
  where id=p_id and public.is_household_member(household_id)
    and version=p_expected_version and deleted_at is null;
  if not found then raise exception 'No se pudo eliminar. Actualiza el historial.'; end if;
end;
$$;

create function public.restore_operation(p_id uuid,p_expected_version bigint)
returns void language plpgsql security definer set search_path='' as $$
begin
  update public.operations set deleted_at=null,version=version+1
  where id=p_id and public.is_household_member(household_id)
    and version=p_expected_version and deleted_at is not null;
  if not found then raise exception 'No se pudo recuperar. Actualiza la papelera.'; end if;
end;
$$;
revoke all on function public.trashed_operations(uuid),public.restore_operation(uuid,bigint) from public,anon;
grant execute on function public.trashed_operations(uuid),public.restore_operation(uuid,bigint) to authenticated;

create table public.dismissed_duplicates (
  household_id uuid not null,
  first_id uuid not null,
  second_id uuid not null,
  first_version bigint not null,
  second_version bigint not null,
  check (first_id <> second_id),
  primary key(household_id,first_id,second_id),
  foreign key(household_id,first_id) references public.operations(household_id,id) on delete cascade,
  foreign key(household_id,second_id) references public.operations(household_id,id) on delete cascade
);
create index dismissed_second on public.dismissed_duplicates(household_id,second_id);
alter table public.dismissed_duplicates enable row level security;
revoke all on public.dismissed_duplicates from public,anon,authenticated;
grant select,insert,delete on public.dismissed_duplicates to authenticated;
create policy dismissed_household on public.dismissed_duplicates to authenticated
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id)
    and exists(select 1 from public.operations where id=first_id and version=first_version)
    and exists(select 1 from public.operations where id=second_id and version=second_version));

-- También impide editar o liquidar MSI desde una pantalla anterior al borrado.
create function public.invalidate_review() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  -- La unión de hogares traslada también la papelera.
  if old.deleted_at is not null and new.deleted_at is not null
     and old.household_id = new.household_id then
    raise exception 'Recupera la operación antes de modificarla.';
  end if;
  delete from public.dismissed_duplicates where household_id=old.household_id
    and (first_id=old.id or second_id=old.id);
  return new;
end;
$$;
create trigger operations_review before update on public.operations
  for each row execute function public.invalidate_review();

-- Un cliente actualizado nunca debe llamar al borrado físico de una base sin migrar.
create function public.trash_operation(p_id uuid,p_expected_version bigint)
returns void language sql security invoker set search_path='' as $$
  select public.delete_operation(p_id,p_expected_version);
$$;
revoke all on function public.trash_operation(uuid,bigint) from public,anon;
grant execute on function public.trash_operation(uuid,bigint) to authenticated;
