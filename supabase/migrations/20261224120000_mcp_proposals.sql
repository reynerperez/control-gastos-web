-- Borradores privados. Ninguna ruta de esta migración escribe en el libro del hogar.
create table public.mcp_proposals (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 minutes',
  changes jsonb not null check (jsonb_typeof(changes) = 'array' and jsonb_array_length(changes) between 1 and 20),
  foreign key (household_id, user_id) references public.household_members(household_id, user_id) on delete cascade
);
create index mcp_proposals_author on public.mcp_proposals(household_id, user_id, expires_at);
create index mcp_proposals_expiry on public.mcp_proposals(expires_at);

alter table public.mcp_proposals enable row level security;
revoke all on public.mcp_proposals from public, anon, authenticated;
grant select on public.mcp_proposals to authenticated;
create policy mcp_proposals_own on public.mcp_proposals for select to authenticated
  using (user_id = (select auth.uid()) and public.is_household_member(household_id) and expires_at > now());

-- Solo esta función puede crear borradores desde una sesión de usuario. Reconstruye
-- cada concepto desde el libro para que el cliente no elija el valor original.
create function public.create_mcp_proposal(p_household uuid, p_changes jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  author uuid := auth.uid();
  item jsonb;
  original record;
  proposed_category uuid;
  proposed_description text;
  evidence text;
  seen uuid[] := '{}';
  snapshot jsonb := '[]';
  proposal_id uuid;
begin
  if author is null or not public.is_household_member(p_household) then
    raise exception 'No se pudo verificar el hogar.';
  end if;
  if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) not between 1 and 20 then
    raise exception 'Propón entre 1 y 20 correcciones.';
  end if;

  -- Orden estable para reconocer reintentos aunque cambie el orden de las filas.
  for item in select value from jsonb_array_elements(p_changes) order by value->>'operation_id' loop
    if jsonb_typeof(item) is distinct from 'object'
      or item - array['operation_id','expected_version','description','category_id','evidence'] <> '{}'::jsonb
      or jsonb_typeof(item->'operation_id') is distinct from 'string'
      or jsonb_typeof(item->'expected_version') is distinct from 'number'
      or jsonb_typeof(item->'evidence') is distinct from 'string'
      or (item ? 'description' and jsonb_typeof(item->'description') <> 'string')
      or (item ? 'category_id' and jsonb_typeof(item->'category_id') <> 'string') then
      raise exception 'Revisa los campos de la propuesta.';
    end if;
    evidence := btrim(item->>'evidence');
    if length(evidence) not between 1 and 300 or evidence ~ '[[:cntrl:]]'
      or (item ? 'description' and (length(btrim(item->>'description')) not between 1 and 160
        or item->>'description' ~ '[[:cntrl:]]')) then
      raise exception 'Revisa la descripción y la evidencia.';
    end if;

    select o.id, o.version, o.date, o.amount, t.id as payment_id,
           d.id as detail_id, d.description, d.category_id
      into original
      from public.operations o
      join public.transactions t on t.operation_id = o.id
      join public.operation_details d on d.operation_id = o.id
      where o.id = (item->>'operation_id')::uuid and o.household_id = p_household
        and o.deleted_at is null and o.type = 'expense' and o.breakdown_status = 'not_required'
        and o.version::text = item->>'expected_version'
        and t.purchase_type = 'one_time' and t.amount = o.amount
        and d.quantity = 1 and d.unit_price = o.amount
        and not exists (select 1 from public.transactions x where x.operation_id = o.id and x.id <> t.id)
        and not exists (select 1 from public.operation_details x where x.operation_id = o.id and x.id <> d.id);
    if not found or original.id = any(seen) then
      raise exception 'Revisa la versión y selecciona cada gasto simple una sola vez.';
    end if;
    seen := array_append(seen, original.id);
    proposed_description := coalesce(btrim(item->>'description'), original.description);
    proposed_category := coalesce((item->>'category_id')::uuid, original.category_id);
    if item ? 'category_id' and not exists (
      select 1 from public.categories c where c.id = proposed_category
        and c.household_id = p_household and c.type = 'expense' and not c.archived
    ) then
      raise exception 'Elige una categoría de gasto activa del hogar.';
    end if;
    if proposed_description is not distinct from original.description
      and proposed_category is not distinct from original.category_id then
      raise exception 'La corrección debe cambiar la descripción o la categoría.';
    end if;
    snapshot := snapshot || jsonb_build_array(jsonb_build_object(
      'operation_id', original.id, 'expected_version', original.version,
      'payment_id', original.payment_id, 'detail_id', original.detail_id,
      'date', original.date, 'amount_cents', (original.amount * 100)::bigint,
      'before', jsonb_build_object('description', original.description, 'category_id', original.category_id),
      'after', jsonb_build_object('description', proposed_description, 'category_id', proposed_category),
      'evidence', evidence
    ));
  end loop;

  -- Un reintento simultáneo conserva el identificador y el vencimiento inicial.
  perform pg_advisory_xact_lock(hashtextextended(author::text, 46));
  select id into proposal_id from public.mcp_proposals
    where household_id = p_household and user_id = author and expires_at > now() and changes = snapshot;
  if found then return proposal_id; end if;
  if (select count(*) from public.mcp_proposals
      where household_id = p_household and user_id = author and expires_at > now()) >= 20 then
    raise exception 'Ya hay 20 propuestas vigentes. Espera a que venza una.';
  end if;
  insert into public.mcp_proposals(household_id, user_id, changes)
    values(p_household, author, snapshot) returning id into proposal_id;
  return proposal_id;
end;
$$;
revoke all on function public.create_mcp_proposal(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.create_mcp_proposal(uuid,jsonb) to authenticated;

-- La política deja de mostrar el contenido al vencer, incluso si la limpieza se retrasa.
select cron.schedule('control-gastos-mcp-limpieza', '*/15 * * * *', $job$
  delete from public.mcp_proposals where expires_at <= now();
$job$);
