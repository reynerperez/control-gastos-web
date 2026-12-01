create table public.receipt_scan_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  minute timestamptz not null,
  attempts smallint not null
);

alter table public.receipt_scan_limits enable row level security;
revoke all on public.receipt_scan_limits from public, anon, authenticated;

create function public.claim_receipt_scan()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  scan_minute timestamptz := date_trunc('minute', now());
begin
  if caller is null then
    return false;
  end if;

  insert into public.receipt_scan_limits as limits (user_id, minute, attempts)
  values (caller, scan_minute, 1)
  on conflict (user_id) do update
    set minute = greatest(limits.minute, excluded.minute),
        attempts = case when limits.minute < excluded.minute then 1 else limits.attempts + 1 end
    where limits.minute < excluded.minute or limits.attempts < 6;

  return found;
end;
$$;

revoke all on function public.claim_receipt_scan() from public, anon;
grant execute on function public.claim_receipt_scan() to authenticated;
