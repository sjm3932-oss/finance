-- 0034_protect_api_secrets.sql
-- Close the API secret exfiltration chain:
-- 1. Remove unsafe client-side self-insert into public.users (must use register_couple_user RPC).
-- 2. Cross-check auth.users + public.allowed_emails inside is_couple_member().
-- 3. Prevent email_is_allowed(text) from acting as an allow-list enumeration oracle.
-- 4. Revoke direct table privileges on public.app_settings from non-service roles.
-- 5. Remove client Storage read access to the backups bucket (service_role / dashboard only).
-- 6. Revoke explicit anon/authenticated EXECUTE grants on privileged SECURITY DEFINER functions
--    (notably invoke_edge_function, worker claim/touch RPCs, and trigger functions).
-- 7. Allow invoke_edge_function() to read secrets from Supabase Vault first, with app_settings
--    fallback, and validate function name characters.

-- 1. Lock down public.users self-registration and email updates
drop policy if exists couple_insert_self_user on public.users;

create unique index if not exists idx_users_email_normalized
  on public.users (lower(trim(email)));

-- 2. Harden is_couple_member() to cross-check auth.users and allowed_emails
create or replace function public.is_couple_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.users u
    join auth.users au on au.id = u.id
    join public.allowed_emails ae
      on lower(trim(ae.email)) = lower(trim(au.email))
    where u.id = auth.uid()
  );
$$;

revoke all on function public.is_couple_member() from public, anon, authenticated;
grant execute on function public.is_couple_member() to authenticated;
grant execute on function public.is_couple_member() to service_role;

drop policy if exists couple_update_self_user on public.users;
create policy couple_update_self_user on public.users
  for update to authenticated
  using (id = auth.uid() and public.is_couple_member())
  with check (
    id = auth.uid()
    and public.is_couple_member()
    and lower(trim(email)) = lower(trim(coalesce(auth.jwt() ->> 'email', '')))
  );

-- 3. Prevent email_is_allowed(text) enumeration by authenticated callers
create or replace function public.email_is_allowed(p_email text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    case
      when p_email is null or trim(p_email) = '' then false
      when auth.uid() is not null
        and coalesce(auth.role(), '') <> 'service_role'
        and lower(trim(p_email)) <> lower(trim(coalesce(auth.jwt() ->> 'email', '')))
        then false
      else exists (
        select 1
        from public.allowed_emails ae
        where lower(trim(ae.email)) = lower(trim(p_email))
      )
    end;
$$;

revoke all on function public.email_is_allowed(text) from public, anon, authenticated;
grant execute on function public.email_is_allowed(text) to authenticated;
grant execute on function public.email_is_allowed(text) to service_role;

-- 4. Explicitly revoke non-service table privileges on public.app_settings
revoke all on public.app_settings from public, anon, authenticated;
grant select, insert, update on public.app_settings to service_role;

-- 5. Remove client read policy on the backups Storage bucket (admin/service_role only)
drop policy if exists couple_select_backups on storage.objects;

-- 6. Prefer Supabase Vault secrets in invoke_edge_function(), validate function name,
--    and revoke anon/authenticated EXECUTE (Supabase default privileges grant EXECUTE to anon).
create or replace function public.invoke_edge_function(
  p_function_name text,
  p_body jsonb default '{}'::jsonb
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_base text;
  v_key text;
  v_cron_secret text;
  v_url text;
  v_headers jsonb;
  v_request_id bigint;
begin
  if p_function_name is null or p_function_name !~ '^[a-z0-9-]+$' then
    raise exception 'Invalid edge function name';
  end if;

  -- Prefer Supabase Vault when available
  begin
    select decrypted_secret into v_base
    from vault.decrypted_secrets
    where name = 'supabase_url'
    limit 1;

    select decrypted_secret into v_key
    from vault.decrypted_secrets
    where name = 'service_role_key'
    limit 1;

    select decrypted_secret into v_cron_secret
    from vault.decrypted_secrets
    where name = 'cron_secret'
    limit 1;
  exception when undefined_table or invalid_schema_name or insufficient_privilege then
    v_base := null;
    v_key := null;
    v_cron_secret := null;
  end;

  -- Fallback to app_settings for existing deployments
  if v_base is null then
    select value into v_base from public.app_settings where key = 'supabase_url';
  end if;
  if v_key is null then
    select value into v_key from public.app_settings where key = 'service_role_key';
  end if;

  if v_base is null or v_key is null then
    raise notice 'vault/app_settings missing supabase_url or service_role_key — skip invoke %', p_function_name;
    return null;
  end if;

  v_url := rtrim(v_base, '/') || '/functions/v1/' || p_function_name;
  v_headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'Authorization', 'Bearer ' || v_key
  );
  if v_cron_secret is not null and trim(v_cron_secret) <> '' then
    v_headers := v_headers || jsonb_build_object('x-cron-secret', v_cron_secret);
  end if;

  select net.http_post(
    url := v_url,
    headers := v_headers,
    body := p_body
  ) into v_request_id;

  return v_request_id;
end;
$$;

revoke all on function public.invoke_edge_function(text, jsonb) from public, anon, authenticated;
grant execute on function public.invoke_edge_function(text, jsonb) to service_role;

-- 7. Revoke unintended anon/authenticated EXECUTE grants on internal SECURITY DEFINER functions
revoke all on function public.register_couple_user(text) from public, anon, authenticated;
grant execute on function public.register_couple_user(text) to authenticated;
grant execute on function public.register_couple_user(text) to service_role;

revoke all on function public.claim_kis_sync_job() from public, anon, authenticated;
grant execute on function public.claim_kis_sync_job() to service_role;

revoke all on function public.claim_toss_sync_job() from public, anon, authenticated;
grant execute on function public.claim_toss_sync_job() to service_role;

revoke all on function public.touch_toss_sync_worker(text) from public, anon, authenticated;
grant execute on function public.touch_toss_sync_worker(text) to service_role;

revoke all on function public.commit_ocr_staging() from public, anon, authenticated;
revoke all on function public.apply_debt_transaction() from public, anon, authenticated;
revoke all on function public.apply_trade_to_holdings() from public, anon, authenticated;
