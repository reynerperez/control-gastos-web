-- Una revisión vive en el mismo borrador. Al resolverlo vence como borrador
-- (incluidos el límite de pendientes y la deduplicación de 4.6).
alter table public.mcp_proposals
  add column review jsonb,
  add column resolved_at timestamptz,
  add column result jsonb,
  add constraint mcp_resolution check ((resolved_at is null) = (result is null));

-- El desafío es privado. La PWA solo necesita leer el resultado.
revoke select on public.mcp_proposals from authenticated;
grant select(id,household_id,user_id,created_at,expires_at,changes,resolved_at,result)
  on public.mcp_proposals to authenticated;
alter policy mcp_proposals_own on public.mcp_proposals using (
  user_id = (select auth.uid()) and public.is_household_member(household_id)
  and (expires_at > now() or resolved_at > now() - interval '30 days')
);

-- La sesión original fija el contenido que se va a confirmar. Solo vale el
-- último intento y una segunda sesión de contraseña posterior a la revisión.
create function public.prepare_mcp_review(p_id uuid, p_household uuid, p_decision jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  sid uuid := (auth.jwt()->>'session_id')::uuid;
begin
  if not exists (select 1 from auth.sessions where id=sid and user_id=auth.uid() and oauth_client_id is null)
    or not public.is_household_member(p_household)
    or jsonb_typeof(p_decision) is distinct from 'object'
    or octet_length(p_decision::text)>65536 then
    raise exception 'Revisa tu sesión y la selección.';
  end if;
  update public.mcp_proposals set review=jsonb_build_object(
    'session',sid,'at',clock_timestamp(),'digest',encode(sha256(convert_to(p_decision::text,'UTF8')),'hex'))
    where id=p_id and household_id=p_household and user_id=auth.uid()
      and resolved_at is null and expires_at>clock_timestamp();
  if not found then raise exception 'Esta propuesta ya no está disponible.'; end if;
end;
$$;

create function public.resolve_mcp_proposal(p_id uuid, p_household uuid, p_decision jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  draft public.mcp_proposals;
  sid uuid := (auth.jwt()->>'session_id')::uuid;
  item jsonb;
  original jsonb;
  op public.operations;
  detail public.operation_details;
  tx public.transactions;
  target uuid;
  label text;
  applied jsonb := '[]';
  receipt jsonb;
  selection jsonb := p_decision->'selection';
  discard boolean := p_decision = '{"action":"discard"}'::jsonb;
begin
  perform 1 from public.household_members where household_id=p_household and user_id=auth.uid() for share;
  if not found then raise exception 'No tienes acceso a este hogar.'; end if;
  select * into draft from public.mcp_proposals where id=p_id and household_id=p_household
    and user_id=auth.uid() for update;
  if not found or draft.resolved_at is not null or draft.expires_at<=clock_timestamp() then
    raise exception 'Esta propuesta ya no está disponible.';
  end if;
  if draft.review is null or (draft.review->>'at')::timestamptz < clock_timestamp()-interval '2 minutes'
    or draft.review->>'digest' is distinct from encode(sha256(convert_to(p_decision::text,'UTF8')),'hex')
    or not exists (select 1 from auth.sessions where id=(draft.review->>'session')::uuid and user_id=auth.uid())
    or not exists (select 1 from auth.sessions where id=sid and user_id=auth.uid() and oauth_client_id is null
      and id<>(draft.review->>'session')::uuid and created_at >= (draft.review->>'at')::timestamptz)
    or not (coalesce(auth.jwt()->'amr','[]') @> '[{"method":"password"}]') then
    raise exception 'Confirma de nuevo la selección con tu contraseña.';
  end if;
  if not discard then
    if p_decision->>'action' is distinct from 'apply' or p_decision - 'action' - 'selection' <> '{}'
      or jsonb_typeof(selection) is distinct from 'array' or jsonb_array_length(selection) not between 1 and 20
      or (select count(distinct value->>'operation_id') from jsonb_array_elements(selection))<>jsonb_array_length(selection) then
      raise exception 'Revisa la selección.';
    end if;

    -- Mismo orden y bloqueo que save_operation. Un conflicto revierte todo el lote.
    for item in select value from jsonb_array_elements(selection) order by value->>'operation_id' loop
      select value into original from jsonb_array_elements(draft.changes)
        where value->>'operation_id'=item->>'operation_id';
      if not found or item->'expected_version' is distinct from original->'expected_version'
        or item - array['operation_id','expected_version','description','category_id','category_name','previous_category_name','merchant'] <> '{}'
        or not (item ?& array['description','category_id','category_name','previous_category_name','merchant'])
        or jsonb_typeof(item->'description') not in ('string','null')
        or jsonb_typeof(item->'category_id') not in ('string','null')
        or (item->'description'=original#>'{before,description}' and item->'category_id'=original#>'{before,category_id}') then
        raise exception 'Revisa los campos seleccionados.';
      end if;
      label := item->>'description';
      target := (item->>'category_id')::uuid;
      if item->'category_id' is distinct from coalesce(to_jsonb(target),'null')
        or (target is null and item->>'category_name' is not null)
        or (original#>>'{before,category_id}' is null and item->>'previous_category_name' is not null) then
        raise exception 'Revisa la categoría.';
      end if;
      if label is distinct from original#>>'{before,description}' and
        (label is null or label<>btrim(label) or length(label) not between 1 and 160 or label ~ '[[:cntrl:]]') then
        raise exception 'Revisa el concepto.';
      end if;

      perform pg_advisory_xact_lock(hashtextextended(item->>'operation_id',0));
      select * into op from public.operations where id=(item->>'operation_id')::uuid
        and household_id=p_household and deleted_at is null and type='expense'
        and breakdown_status='not_required' and version=(original->>'expected_version')::bigint
        and date=(original->>'date')::date and amount*100=(original->>'amount_cents')::bigint
        and merchant is not distinct from item->>'merchant' for update;
      select * into tx from public.transactions where operation_id=op.id and household_id=p_household
        and id=(original->>'payment_id')::uuid and purchase_type='one_time' and amount=op.amount for update;
      select * into detail from public.operation_details where operation_id=op.id
        and id=(original->>'detail_id')::uuid and quantity=1 and unit_price=op.amount for update;
      if op.id is null or tx.id is null or detail.id is null
        or detail.description is distinct from original#>>'{before,description}'
        or detail.category_id is distinct from (original#>>'{before,category_id}')::uuid
        or exists(select 1 from public.transactions where operation_id=op.id and id<>tx.id)
        or exists(select 1 from public.operation_details where operation_id=op.id and id<>detail.id) then
        raise exception 'El gasto cambió. Revisa de nuevo la selección.';
      end if;
      if (detail.category_id is not null and not exists(select 1 from public.categories
          where id=detail.category_id and household_id=p_household and name=item->>'previous_category_name' for share))
        or (target is null and detail.category_id is not null)
        or (target is not null and not exists(select 1 from public.categories where id=target
          and household_id=p_household and type='expense' and name=item->>'category_name'
          and (not archived or id=detail.category_id) for share)) then
        raise exception 'La categoría cambió. Revisa la selección.';
      end if;
      perform public.save_operation(op.id,p_household,
        to_jsonb(op)||jsonb_build_object('details',jsonb_build_array(to_jsonb(detail)||
          jsonb_build_object('description',label,'category_id',target))),
        jsonb_build_array(to_jsonb(tx)),op.version);
      applied := applied || jsonb_build_array(item);
    end loop;
  end if;
  receipt := jsonb_build_object('status',case when discard then 'descartada' else 'aplicada' end,
    'applied',applied,'omitted',jsonb_array_length(draft.changes)-jsonb_array_length(applied));
  update public.mcp_proposals set resolved_at=clock_timestamp(), expires_at=now(),
    result=receipt, review=null where id=p_id and expires_at>clock_timestamp();
  if not found then raise exception 'La propuesta venció.'; end if;
  return receipt;
end;
$$;
revoke all on function public.prepare_mcp_review(uuid,uuid,jsonb),public.resolve_mcp_proposal(uuid,uuid,jsonb)
  from public, anon, authenticated;
grant execute on function public.prepare_mcp_review(uuid,uuid,jsonb),public.resolve_mcp_proposal(uuid,uuid,jsonb)
  to authenticated;

-- Credencial delegada de 30 días. La única copia del secreto en claro queda
-- en el llavero. Renovarla sustituye la anterior incluso en otros equipos.
create function public.issue_mcp_key(p_proposals boolean default false)
returns text language plpgsql security definer set search_path='' as $$
declare
  member public.household_members;
  token text := encode(extensions.gen_random_bytes(32),'hex');
  key_name text := 'cg-mcp:'||auth.uid();
begin
  select * into member from public.household_members where user_id=auth.uid() order by joined_at limit 1;
  if not found then raise exception 'No tienes un hogar activo.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(key_name,48));
  delete from vault.secrets where name=key_name;
  perform vault.create_secret(jsonb_build_object('home',member.household_id,'proposals',coalesce(p_proposals,false),
    'digest',encode(sha256(convert_to(token,'UTF8')),'hex'))::text,key_name);
  return auth.uid()::text||'.'||token;
end;
$$;
revoke all on function public.issue_mcp_key(boolean) from public,anon,authenticated;
grant execute on function public.issue_mcp_key(boolean) to authenticated;

create function public.mcp_access(p_proposals boolean) returns public.household_members
language plpgsql security definer set search_path='' as $$
declare
  token text := current_setting('request.headers',true)::jsonb->>'x-mcp-key';
  member public.household_members;
  credential jsonb;
  issued_at timestamptz;
begin
  if token is null or token !~ '^[0-9a-f-]{36}[.][0-9a-f]{64}$' then
    raise exception 'Falta la clave del MCP.';
  end if;
  select decrypted_secret::jsonb,created_at into credential,issued_at from vault.decrypted_secrets
    where name='cg-mcp:'||split_part(token,'.',1) and created_at>now()-interval '30 days';
  if not found or credential->>'digest' is distinct from encode(sha256(convert_to(split_part(token,'.',2),'UTF8')),'hex')
    or (p_proposals and credential->>'proposals' is distinct from 'true') then
    raise exception 'Vuelve a conectar el MCP con los permisos necesarios.';
  end if;
  select h.* into member from public.household_members h
    join auth.users u on u.id=h.user_id and u.deleted_at is null and (u.banned_until is null or u.banned_until<now())
    where h.user_id=split_part(token,'.',1)::uuid and h.household_id=(credential->>'home')::uuid
      and h.joined_at<=issued_at;
  if not found then raise exception 'Vuelve a conectar el MCP con los permisos necesarios.'; end if;
  return member;
end;
$$;
revoke all on function public.mcp_access(boolean) from public,anon,authenticated;

create function public.revoke_mcp_key() returns void language plpgsql security definer set search_path='' as $$
declare
  member public.household_members;
begin
  member := public.mcp_access(false);
  perform pg_advisory_xact_lock(hashtextextended('cg-mcp:'||member.user_id,48));
  member := public.mcp_access(false);
  delete from vault.secrets where name='cg-mcp:'||member.user_id;
end;
$$;

create function public.mcp_draft(p_changes jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  member public.household_members := public.mcp_access(true);
  previous text := current_setting('request.jwt.claim.sub',true);
  draft uuid;
begin
  -- Identidad acotada a la llamada interna al validador de 4.6.
  perform set_config('request.jwt.claim.sub',member.user_id::text,true);
  draft := public.create_mcp_proposal(member.household_id,p_changes);
  perform set_config('request.jwt.claim.sub',coalesce(previous,''),true);
  return draft;
end;
$$;

-- El proceso solo puede consultar estas proyecciones. Ninguna acepta identidad,
-- hogar, nombres de columnas o consultas SQL proporcionados por el cliente.
create function public.mcp_read(p_resource text, p_id uuid default null, p_month date default null)
returns setof jsonb language plpgsql security definer set search_path='' as $$
declare
  member public.household_members := public.mcp_access(p_resource in ('proposal','history'));
  home uuid := member.household_id;
begin
  case p_resource
    when 'identity' then return next jsonb_build_object('household_id',home,'user_id',member.user_id);
    when 'categories' then return query select jsonb_build_object('id',id,'type',type,'name',name,'archived',archived)
      from public.categories where household_id=home order by id;
    when 'payment_methods' then return query select jsonb_build_object(
      'id',id,'name',name,'type',type,'last_four_digits',last_four_digits,'closing_day',closing_day,
      'grace_days',grace_days,'grace_days_type',grace_days_type,'due_day',due_day)
      from public.payment_methods m where household_id=home order by id;
    when 'holidays' then return query select jsonb_build_object('id',id,'holiday_date',holiday_date)
      from public.holidays where country_code='MX' order by id;
    when 'budgets' then return query select jsonb_build_object('id',id,'category_id',category_id,'amount',amount)
      from public.budgets where household_id=home and month=p_month order by id;
    when 'recurring_charges' then return query select jsonb_build_object(
      'id',id,'name',name,'category_id',category_id,'payment_method_id',payment_method_id,
      'amount',amount,'is_variable_amount',is_variable_amount,'frequency',frequency,'charge_day',charge_day,
      'start_date',start_date,'end_date',end_date,'active',active)
      from public.recurring_charges r where household_id=home and (p_id is null or payment_method_id=p_id)
      order by name,id;
    when 'card_statements' then return query select jsonb_build_object(
      'payment_method_id',s.payment_method_id,'closing_date',s.closing_date,'due_date',s.due_date,
      'amount_due',s.amount_due,'minimum_payment',s.minimum_payment,
      'id',s.payment_method_id::text||':'||s.closing_date::text,
      'payments',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'amount',p.amount,'paid_on',p.paid_on) order by p.id)
        from public.card_payments p where p.payment_method_id=s.payment_method_id and p.closing_date=s.closing_date),'[]'))
      from public.card_statements s join public.payment_methods m on m.id=s.payment_method_id
      where m.household_id=home and (p_id is null or m.id=p_id) order by s.payment_method_id,s.closing_date;
    when 'transactions','operation','installments' then return query
      select jsonb_build_object('id',t.id,'operation_id',o.id,'amount',t.amount,'created_at',t.created_at,
        'payment_method_id',t.payment_method_id,'purchase_type',t.purchase_type,
        'installments_count',t.installments_count,'installments_start_date',t.installments_start_date,
        'installments_paid',t.installments_paid,'installments_settled_at',t.installments_settled_at,'operation',
        jsonb_build_object('id',o.id,'version',o.version,'date',o.date,'amount',o.amount,'type',o.type,
          'merchant',o.merchant,'created_at',o.created_at,'details',coalesce((
            select jsonb_agg(jsonb_build_object('id',d.id,'category_id',d.category_id,'quantity',d.quantity,
              'unit_price',d.unit_price)||case when p_resource='operation' then jsonb_build_object('description',d.description)
              else '{}'::jsonb end order by d.id)
            from public.operation_details d where d.operation_id=o.id),'[]')))
      from public.transactions t join public.operations o on o.id=t.operation_id
      where o.household_id=home and t.household_id=home and o.deleted_at is null
        and case p_resource when 'operation' then o.id=p_id when 'installments' then t.purchase_type='installments'
          else p_id is null or t.payment_method_id=p_id end
      order by t.created_at desc,t.id desc;
    when 'proposal','history' then return query
      select jsonb_build_object('id',id,'created_at',created_at,'expires_at',expires_at,
        'resolved_at',resolved_at,'result',result)||
        case when p_resource='proposal' then jsonb_build_object('changes',changes) else '{}'::jsonb end
      from public.mcp_proposals where user_id=member.user_id and household_id=home
        and (expires_at>now() or resolved_at>now()-interval '30 days')
        and case when p_resource='proposal' then id=p_id else resolved_at is not null end
      order by resolved_at desc,id limit 20;
    else raise exception 'Consulta no disponible.';
  end case;
end;
$$;
revoke all on function public.mcp_read(text,uuid,date),public.mcp_draft(jsonb),public.revoke_mcp_key()
  from public,anon,authenticated;
grant execute on function public.mcp_read(text,uuid,date),public.mcp_draft(jsonb),public.revoke_mcp_key() to anon;

select cron.schedule('control-gastos-mcp-limpieza', '*/15 * * * *', $job$
  delete from public.mcp_proposals where (resolved_at is null and expires_at <= now())
    or resolved_at <= now()-interval '30 days';
  delete from vault.secrets where name like 'cg-mcp:%' and created_at <= now()-interval '30 days';
$job$);
