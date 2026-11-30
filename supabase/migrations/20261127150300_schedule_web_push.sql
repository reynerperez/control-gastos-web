create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Sin los dos secretos de Vault o sin espacios elegibles, PostgreSQL no invoca la función.
select cron.schedule('control-gastos-web-push', '*/10 * * * *', $job$
  select net.http_post(
    url := rtrim(project_url.decrypted_secret, '/') || '/functions/v1/web-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-web-push-cron-secret', cron_secret.decrypted_secret
    ),
    timeout_milliseconds := 120000
  )
  from vault.decrypted_secrets project_url
  cross join vault.decrypted_secrets cron_secret
  where project_url.name = 'web_push_project_url'
    and cron_secret.name = 'web_push_cron_secret'
    and exists (select 1 from public.web_push_due_households());
$job$);

select cron.schedule('control-gastos-web-push-limpieza', '15 4 * * *', $job$
  delete from public.web_push_deliveries where claimed_at < now() - interval '60 days';
$job$);
