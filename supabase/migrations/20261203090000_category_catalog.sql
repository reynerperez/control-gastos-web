-- Los selectores actuales (web y móvil) leen el nombre y estilo efectivos.
create table public.category_groups (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  icon text not null,
  color text not null,
  unique (household_id, id)
);
create unique index category_groups_name_idx on public.category_groups (household_id, lower(btrim(name)));

alter table public.categories
  add column group_id uuid,
  add column short_name text,
  add column archived boolean not null default false,
  add unique (household_id, id),
  add foreign key (household_id, group_id)
    references public.category_groups (household_id, id) on delete set null (group_id);
create index categories_group_idx on public.categories (household_id, group_id);

create table public.category_classifications (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  unique (household_id, id)
);
create unique index category_classifications_name_idx
  on public.category_classifications (household_id, lower(btrim(name)));

create table public.category_classification_groups (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  classification_id uuid not null,
  name text not null check (btrim(name) <> ''),
  position integer not null default 0 check (position >= 0),
  unique (household_id, classification_id, id),
  foreign key (household_id, classification_id)
    references public.category_classifications (household_id, id) on delete cascade
);

create table public.category_classification_assignments (
  household_id uuid not null,
  classification_id uuid not null,
  group_id uuid not null,
  category_id uuid not null,
  primary key (classification_id, category_id),
  foreign key (household_id, classification_id, group_id)
    references public.category_classification_groups (household_id, classification_id, id) on delete cascade,
  foreign key (household_id, category_id)
    references public.categories (household_id, id) on delete cascade
);
create index category_assignments_category_idx on public.category_classification_assignments (household_id, category_id);
create index category_assignments_group_idx on public.category_classification_assignments (household_id, classification_id, group_id);

do $$
declare
  relation text;
begin
  foreach relation in array array['category_groups', 'category_classifications',
    'category_classification_groups', 'category_classification_assignments']
  loop
    execute format('alter table public.%I enable row level security', relation);
    execute format('revoke all on table public.%I from public, anon, authenticated', relation);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', relation);
    execute format('create policy household_access on public.%I for all to authenticated
      using (public.is_household_member(household_id))
      with check (public.is_household_member(household_id))', relation);
  end loop;
end;
$$;

create function public.apply_category_group_style()
returns trigger language plpgsql set search_path = public, pg_temp
as $$
declare
  family public.category_groups%rowtype;
  label_prefix text;
begin
  if new.group_id is null then
    new.short_name := null;
    return new;
  end if;

  select * into family from public.category_groups
   where household_id = new.household_id and id = new.group_id for share;
  if not found then
    raise exception 'El grupo no pertenece a este espacio.';
  end if;

  label_prefix := family.name || ' · ';
  if tg_op = 'UPDATE' then
    -- Los clientes anteriores solo escriben el nombre completo.
    if new.name is distinct from old.name and new.short_name is not distinct from old.short_name
       and new.group_id is not distinct from old.group_id then
      new.short_name := case when starts_with(new.name, label_prefix)
        then substr(new.name, char_length(label_prefix) + 1) else new.name end;
    end if;
  end if;

  new.short_name := nullif(btrim(new.short_name), '');
  if new.short_name is null then
    raise exception 'Escribe el nombre de la categoría.';
  end if;
  new.name := label_prefix || new.short_name;
  new.icon := family.icon;
  new.color := family.color;
  return new;
end;
$$;

create trigger set_category_group_style
before insert or update of household_id, group_id, short_name, name, icon, color on public.categories
for each row execute function public.apply_category_group_style();

create function public.sync_category_group_style()
returns trigger language plpgsql set search_path = public, pg_temp
as $$
begin
  update public.categories set short_name = short_name
   where household_id = new.household_id and group_id = new.id;
  return new;
end;
$$;

create trigger sync_category_group_style
after update of name, icon, color on public.category_groups
for each row when (old.name is distinct from new.name or old.icon is distinct from new.icon or old.color is distinct from new.color)
execute function public.sync_category_group_style();

-- Guarda los grupos y asignaciones juntos. Conserva el identificador de cada grupo al editarlo.
create function public.save_category_classification(
  p_household uuid, p_id uuid, p_name text, p_groups jsonb
) returns void language plpgsql set search_path = public, pg_temp
as $$
declare
  item jsonb;
  item_id uuid;
  group_ids uuid[] := '{}';
  group_names text[] := '{}';
  group_name text;
begin
  if auth.uid() is null or not public.is_household_member(p_household) then
    raise exception 'No tienes acceso a este espacio.';
  end if;
  if nullif(btrim(p_name), '') is null or p_groups is null
     or jsonb_typeof(p_groups) <> 'array' or jsonb_array_length(p_groups) = 0 then
    raise exception 'Escribe el nombre de la clasificación y agrega al menos un grupo.';
  end if;

  insert into public.category_classifications (id, household_id, name)
  values (p_id, p_household, btrim(p_name))
  on conflict (id) do update set name = excluded.name
    where category_classifications.household_id = excluded.household_id;
  if not found then raise exception 'La clasificación no pertenece a este espacio.'; end if;

  delete from public.category_classification_assignments
   where household_id = p_household and classification_id = p_id;

  for item in select value from jsonb_array_elements(p_groups) loop
    item_id := (item ->> 'id')::uuid;
    group_name := nullif(btrim(item ->> 'name'), '');
    if item_id is null or item_id = any(group_ids) or group_name is null or lower(group_name) = any(group_names) then
      raise exception 'Cada grupo necesita un nombre distinto.';
    end if;
    insert into public.category_classification_groups (id, household_id, classification_id, name, position)
    values (item_id, p_household, p_id, group_name, cardinality(group_ids))
    on conflict (id) do update set name = excluded.name, position = excluded.position
      where category_classification_groups.household_id = excluded.household_id
        and category_classification_groups.classification_id = excluded.classification_id;
    if not found then raise exception 'El grupo no pertenece a esta clasificación.'; end if;
    group_ids := array_append(group_ids, item_id);
    group_names := array_append(group_names, lower(group_name));
    insert into public.category_classification_assignments (household_id, classification_id, group_id, category_id)
    select p_household, p_id, item_id, category_id::uuid
    from jsonb_array_elements_text(item -> 'category_ids') as categories(category_id);
  end loop;

  delete from public.category_classification_groups
   where household_id = p_household and classification_id = p_id and id <> all(group_ids);
end;
$$;
revoke all on function public.save_category_classification(uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.save_category_classification(uuid, uuid, text, jsonb) to authenticated;

create unique index categories_group_name_idx
  on public.categories (group_id, type, lower(short_name)) where group_id is not null;

create function public.category_catalog_key(value text)
returns text language sql immutable strict set search_path = public, pg_temp
as $$
  select btrim(regexp_replace(translate(lower(value),
    'áéíóúüñ', 'aeiouun'), '[^a-z0-9]+', ' ', 'g'));
$$;

create function public.seed_category_catalog(p_household uuid, p_user uuid, p_migrate boolean)
returns void language plpgsql set search_path = public, pg_temp
as $$
declare
  item record;
  old_id uuid;
  matches uuid[];
  selected_id uuid;
  catalog_ids uuid[] := '{}';
  family public.category_groups%rowtype;
  full_label text;
begin
  insert into public.category_groups (household_id, name, icon, color)
  values
    (p_household, 'Hogar', 'home', '#8B5CF6'),
    (p_household, 'Mascotas', 'paw', '#14B8A6'),
    (p_household, 'Personal', 'person', '#EC4899'),
    (p_household, 'Transporte', 'car', '#3B82F6'),
    (p_household, 'Creativo', 'sparkles', '#F59E0B'),
    (p_household, 'Ocio', 'game-controller', '#F97316')
  on conflict (household_id, lower(btrim(name))) do nothing;

  for item in select * from (values
    (null, 'Telefonía móvil', 'call', '#0EA5E9', false, array['telefonia celular', 'telefonia', 'comunicaciones telefonia movil']),
    (null, 'Despensa', 'cart', '#14B8A6', true, array['alimentos y despensa', 'supermercado']),
    ('Hogar', 'Mantenimiento', null, null, false, array['hogar mantenimiento reparacion', 'hogar mantenimiento y reparaciones', 'hogar reparacion']),
    ('Hogar', 'Equipamiento', null, null, false, array['hogar equipamento', 'hogar equipamiento basico']),
    ('Hogar', 'Servicios', null, null, false, array['hogar servicios del hogar', 'servicios del hogar']),
    ('Hogar', 'Accesorios', null, null, false, array['hogar decoracion']),
    ('Hogar', 'Jardín', null, null, false, array['jardin']),
    ('Mascotas', 'Alimentación', null, null, false, array['bbs alimento', 'bbs alimentacion', 'mascotas alimento']),
    ('Mascotas', 'Salud', null, null, false, array['bbs salud', 'mascotas veterinaria', 'mascotas veterinaria y medicamentos']),
    ('Mascotas', 'Juguetes y accesorios', null, null, false, array['bbs accesorios', 'mascotas accesorios']),
    ('Personal', 'Salud', null, null, true, array['us salud', 'salud']),
    ('Personal', 'Autocuidado e higiene', null, null, false, array['us autocuidado higiene', 'us autocuidado e higiene', 'personal higiene y cuidado basico']),
    ('Personal', 'Trámites', null, null, false, array['us legales tramites', 'personal tramites personales']),
    ('Personal', 'Vestimenta y estética', null, null, false, array['us ropa calzado imagen personal estetica', 'personal ropa calzado imagen personal estetica']),
    ('Transporte', 'Gasolina', null, null, false, array['auto gasolina', 'transporte combustible', 'gasolina']),
    ('Transporte', 'Mantenimiento', null, null, false, array['auto mantenimiento reparacion', 'auto mantenimiento', 'transporte mantenimiento y reparaciones']),
    ('Transporte', 'Trámites', null, null, false, array['auto legales', 'auto tramites', 'transporte tramites vehiculares']),
    ('Transporte', 'Servicio de transporte', null, null, false, array['transporte servicio transporte', 'servicio transporte', 'servicio de transporte', 'pasajes y traslados']),
    ('Transporte', 'Accesorios', null, null, false, array['auto accesorios', 'transporte accesorios y mejoras del auto']),
    ('Creativo', 'Carpintería', null, null, false, array['arte carpinteria reny', 'arte carpinteria', 'carpinteria']),
    ('Creativo', 'Dibujo y pintura', null, null, false, array['arte dibujo pintura', 'arte dibujo y pintura', 'dibujo y pintura']),
    ('Creativo', 'Costura', null, null, false, array['arte costura', 'costura']),
    ('Ocio', 'Suscripciones', null, null, false, array['subscripciones de ocio', 'suscripciones de ocio', 'ocio subscripciones']),
    ('Ocio', 'Antojos y salidas', null, null, false, array['antojo salidas', 'antojos y salidas', 'ocio antojo salidas']),
    ('Ocio', 'Viajes', null, null, false, array['viajes']),
    ('Ocio', 'Regalos', null, null, false, array['regalos']),
    (null, 'Impuestos', 'receipt-outline', '#F59E0B', false, array['impuestos y contribuciones']),
    (null, 'Multas', 'warning', '#EF4444', false, array['multas y recargos']),
    (null, 'Apoyo a terceros', 'gift', '#EC4899', false, array['apoyo economico a terceros']),
    (null, 'No reconocido', 'alert-circle-outline', '#8A8A8A', false, array['cargo no reconocido'])
  ) as catalog(family_name, label, icon, color, breakdown, aliases)
  loop
    select * into family from public.category_groups
     where household_id = p_household and name = item.family_name;
    full_label := case when family.id is not null then family.name || ' · ' || item.label else item.label end;

    select array_agg(c.id order by (c.name = full_label) desc, c.created_at, c.id) into matches
    from public.categories c
    where c.household_id = p_household and c.type = 'expense'
      and (public.category_catalog_key(c.name) = public.category_catalog_key(full_label)
        or (p_migrate and public.category_catalog_key(c.name) = any(item.aliases)));
    selected_id := matches[1];

    if selected_id is null then
      insert into public.categories (user_id, household_id, name, type, icon, color, requires_breakdown, group_id, short_name)
      values (p_user, p_household, full_label, 'expense', coalesce(family.icon, item.icon),
        coalesce(family.color, item.color), item.breakdown, family.id, case when family.id is not null then item.label end)
      returning id into selected_id;
    elsif p_migrate then
      -- Se conserva el identificador de la coincidencia principal y su configuración de desglose.
      update public.categories set name = full_label, group_id = family.id,
        short_name = case when family.id is not null then item.label end
        where id = selected_id;

      foreach old_id in array coalesce(matches[2:], '{}'::uuid[]) loop
        update public.operation_details set category_id = selected_id where category_id = old_id;
        update public.recurring_charges set category_id = selected_id where category_id = old_id;
        -- Si dos categorías se fusionan, se conserva la suma de sus presupuestos del mismo mes.
        update public.budgets target set amount = target.amount + source.amount
         from public.budgets source where source.category_id = old_id
           and target.category_id = selected_id and target.household_id = source.household_id and target.month = source.month;
        delete from public.budgets source where source.category_id = old_id
          and exists (select 1 from public.budgets target where target.category_id = selected_id
            and target.household_id = source.household_id and target.month = source.month);
        update public.budgets set category_id = selected_id where category_id = old_id;
        delete from public.categories where id = old_id;
      end loop;
    end if;
    catalog_ids := array_append(catalog_ids, selected_id);
  end loop;

  if p_migrate then
    -- Las referencias de conceptos y recurrentes quedan en null. Los presupuestos
    -- de esas categorías se eliminan por su clave foránea.
    delete from public.categories
     where household_id = p_household and type = 'expense' and id <> all(catalog_ids);
  else
    insert into public.categories (user_id, household_id, name, icon, color, type)
    values (p_user, p_household, 'Salario', 'cash', '#16A34A', 'income'),
      (p_user, p_household, 'Freelance', 'laptop', '#0EA5E9', 'income'),
      (p_user, p_household, 'Otros ingresos', 'add-circle', '#22C55E', 'income');
  end if;
end;
$$;
revoke all on function public.seed_category_catalog(uuid, uuid, boolean) from public, anon, authenticated;

do $$
declare
  home record;
begin
  for home in select id, created_by from public.households loop
    perform public.seed_category_catalog(home.id, home.created_by, true);
  end loop;
end;
$$;

create function public.seed_new_household_categories()
returns trigger language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  perform public.seed_category_catalog(new.id, new.created_by, false);
  return new;
end;
$$;

create trigger seed_new_household_categories
after insert on public.households for each row execute function public.seed_new_household_categories();

-- Integra el catálogo de un espacio personal antes de mover sus movimientos.
-- Si el destino ya clasificó una categoría, conserva esa clasificación.
create function public.merge_household_category_catalog(p_source uuid, p_target uuid)
returns void language plpgsql set search_path = public, pg_temp
as $$
declare
  category public.categories%rowtype;
  source_group record;
  target_group uuid;
  target_classification uuid;
  target_category uuid;
  assignments jsonb;
begin
  insert into public.category_groups (household_id, name, icon, color)
  select p_target, name, icon, color from public.category_groups where household_id = p_source
  on conflict (household_id, lower(btrim(name))) do nothing;

  insert into public.category_classifications (household_id, name)
  select p_target, name from public.category_classifications where household_id = p_source
  on conflict (household_id, lower(btrim(name))) do nothing;

  for source_group in
    select g.name, g.position, c.name as classification_name
      from public.category_classification_groups g
      join public.category_classifications c on c.id = g.classification_id
     where g.household_id = p_source
     order by g.position, g.id
  loop
    select id into target_classification from public.category_classifications
     where household_id = p_target and lower(btrim(name)) = lower(btrim(source_group.classification_name));

    insert into public.category_classification_groups (household_id, classification_id, name, position)
    select p_target, target_classification, source_group.name, source_group.position
    where not exists (select 1 from public.category_classification_groups
       where classification_id = target_classification and lower(btrim(name)) = lower(btrim(source_group.name)));
  end loop;

  for category in select * from public.categories where household_id = p_source order by created_at, id loop
    select id into target_category from public.categories
     where household_id = p_target and lower(name) = lower(category.name) and type = category.type
     order by created_at, id limit 1;

    select coalesce(jsonb_agg(jsonb_build_object('classification', c.name, 'name', g.name)), '[]'::jsonb)
      into assignments
      from public.category_classification_assignments a
      join public.category_classifications c on c.id = a.classification_id
      join public.category_classification_groups g on g.id = a.group_id
     where a.category_id = category.id;
    delete from public.category_classification_assignments where category_id = category.id;

    if target_category is null then
      select target.id into target_group from public.category_groups source
      join public.category_groups target on target.household_id = p_target
        and lower(btrim(target.name)) = lower(btrim(source.name))
      where source.id = category.group_id;

      update public.categories set household_id = p_target, group_id = target_group where id = category.id;
      target_category := category.id;
    else
      update public.operation_details set category_id = target_category where category_id = category.id;
      update public.recurring_charges set category_id = target_category where category_id = category.id;
      -- Si el espacio de origen tiene duplicados antiguos, evita una colisión al reapuntar presupuestos.
      delete from public.budgets source where source.category_id = category.id and source.household_id = p_source
        and exists (select 1 from public.budgets existing where existing.category_id = target_category
          and existing.household_id = p_source and existing.month = source.month);
      update public.budgets set category_id = target_category where category_id = category.id;
      delete from public.categories where id = category.id;
    end if;

    insert into public.category_classification_assignments (household_id, classification_id, group_id, category_id)
    select p_target, c.id, g.id, target_category
    from jsonb_to_recordset(assignments) as previous(classification text, name text)
    join public.category_classifications c on c.household_id = p_target
      and lower(btrim(c.name)) = lower(btrim(previous.classification))
    join lateral (
      select id from public.category_classification_groups
      where classification_id = c.id and lower(btrim(name)) = lower(btrim(previous.name))
      order by position, id limit 1
    ) g on true
    on conflict (classification_id, category_id) do nothing;
  end loop;
end;
$$;
revoke all on function public.merge_household_category_catalog(uuid, uuid) from public, anon, authenticated;

create or replace function public.join_household(p_code text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id      uuid := auth.uid();
  v_target       public.households%rowtype;
  v_current_id   uuid;
  v_member_count int;
  v_new_id       uuid;
  rec            record;
begin
  if v_user_id is null then
    raise exception 'Debes iniciar sesión.';
  end if;

  select *
    into v_target
    from public.households
   where invite_code = upper(trim(p_code));

  if not found then
    raise exception 'Código de invitación inválido.';
  end if;

  if exists (
    select 1 from public.household_members
     where household_id = v_target.id and user_id = v_user_id
  ) then
    return v_target.id;
  end if;

  select household_id
    into v_current_id
    from public.household_members
   where user_id = v_user_id
   order by joined_at
   limit 1;

  if v_current_id is not null then
    select count(*)
      into v_member_count
      from public.household_members
     where household_id = v_current_id;

    if v_member_count > 1 then
      raise exception 'Ya compartes un espacio. Sal de él antes de unirte a otro.';
    end if;

    perform 1 from public.households where id in (v_current_id, v_target.id) order by id for update;
    perform public.merge_household_category_catalog(v_current_id, v_target.id);

    -- Métodos de pago: misma fusión por nombre (y tipo).
    for rec in
      select * from public.payment_methods where household_id = v_current_id
    loop
      select p.id
        into v_new_id
        from public.payment_methods p
       where p.household_id = v_target.id
         and lower(p.name) = lower(rec.name)
         and p.type = rec.type
       limit 1;

      if v_new_id is not null then
        update public.transactions
           set payment_method_id = v_new_id
         where payment_method_id = rec.id;
        update public.recurring_charges
           set payment_method_id = v_new_id
         where payment_method_id = rec.id;
        delete from public.payment_methods where id = rec.id;
      else
        update public.payment_methods
           set household_id = v_target.id
         where id = rec.id;
      end if;
    end loop;

    update public.operations
       set household_id = v_target.id
     where household_id = v_current_id;

    update public.transactions
       set household_id = v_target.id
     where household_id = v_current_id;
    update public.recurring_charges
       set household_id = v_target.id
     where household_id = v_current_id;

    -- Presupuestos: si el hogar destino ya presupuestó la misma categoría
    -- y mes, se conserva el del destino para no violar la restricción única.
    delete from public.budgets b
     where b.household_id = v_current_id
       and exists (
         select 1
           from public.budgets t
          where t.household_id = v_target.id
            and t.category_id = b.category_id
            and t.month = b.month
       );

    -- Duplicados internos que pudieron aparecer al fusionar categorías.
    delete from public.budgets b
     using public.budgets d
     where b.household_id = v_current_id
       and d.household_id = v_current_id
       and b.category_id = d.category_id
       and b.month = d.month
       and b.id <> d.id
       and b.created_at < d.created_at;

    update public.budgets
       set household_id = v_target.id
     where household_id = v_current_id;

    -- El hogar personal queda vacío; al borrarlo se borra la membresía.
    delete from public.households where id = v_current_id;
  end if;

  insert into public.household_members (household_id, user_id, role)
  values (v_target.id, v_user_id, 'member');

  return v_target.id;
end;
$$;
notify pgrst, 'reload schema';
