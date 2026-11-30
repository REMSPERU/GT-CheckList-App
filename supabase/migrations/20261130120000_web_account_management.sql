create table public.gema_account_history (
  id bigint generated always as identity primary key,
  actor_id uuid not null,
  target_id uuid not null,
  action text not null check (action in (
    'create', 'profile', 'email', 'role', 'activate', 'deactivate',
    'revoke', 'delete', 'password', 'assign_property', 'remove_property'
  )),
  occurred_at timestamptz not null default now()
);

alter table public.gema_account_history enable row level security;
revoke all on public.gema_account_history from public, anon, authenticated;
grant select, insert on public.gema_account_history to service_role;
grant usage on sequence public.gema_account_history_id_seq to service_role;
create index gema_account_history_target_idx
  on public.gema_account_history (target_id, id desc);

-- Auth creates the identity first. The profile, optional assignment and audit
-- entries all succeed together inside the database.
create function public.gema_complete_account_creation(
  p_actor uuid, p_user uuid, p_profile jsonb, p_property uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  profile public.users%rowtype;
begin
  perform pg_catalog.pg_advisory_xact_lock(714261, 1);
  if not exists (
    select 1 from public.users where id = p_actor and role = 'SUPERADMIN' and is_active
  ) then
    raise exception 'ACCOUNT_FORBIDDEN';
  end if;

  profile := pg_catalog.jsonb_populate_record(null::public.users, p_profile);
  select email into profile.email from auth.users where id = p_user for update;
  if not found then
    raise exception 'ACCOUNT_NOT_FOUND';
  end if;

  if p_property is not null then
    perform 1 from public.properties where id = p_property and is_active for share;
    if not found then
      raise exception 'ACCOUNT_INVALID_PROPERTY';
    end if;
  end if;

  insert into public.users (id, email, username, first_name, last_name, role, id_company, is_active, updated_at)
  values (p_user, profile.email, profile.username, profile.first_name, profile.last_name,
    profile.role, profile.id_company, profile.is_active, now())
  on conflict (id) do update set email = excluded.email, username = excluded.username,
    first_name = excluded.first_name, last_name = excluded.last_name, role = excluded.role,
    id_company = excluded.id_company, is_active = excluded.is_active, updated_at = excluded.updated_at;

  insert into public.gema_account_history (actor_id, target_id, action)
  values (p_actor, p_user, 'create');

  if p_property is not null then
    insert into public.user_properties (id, user_id, property_id, assigned_by, assigned_at, updated_at)
    values (pg_catalog.gen_random_uuid(), p_user, p_property, p_actor, now(), now());
    insert into public.gema_account_history (actor_id, target_id, action)
    values (p_actor, p_user, 'assign_property');
  end if;
end;
$$;

revoke all on function public.gema_complete_account_creation(uuid, uuid, jsonb, uuid)
  from public, anon, authenticated;
grant execute on function public.gema_complete_account_creation(uuid, uuid, jsonb, uuid)
  to service_role;

-- Auth owns the login email. Keep the GEMA profile in sync in the same Auth transaction.
create function public.gema_sync_account_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is distinct from old.email then
    update public.users set email = new.email, updated_at = now()
    where id = new.id;
  end if;
  return new;
end;
$$;

revoke all on function public.gema_sync_account_email() from public, anon, authenticated;
create trigger gema_sync_account_email
after update of email on auth.users
for each row execute function public.gema_sync_account_email();

create function public.gema_manage_account(
  p_actor uuid, p_target uuid, p_action text, p_values jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target public.users%rowtype;
  auth_target auth.users%rowtype;
  link record;
  in_use boolean;
  next_role text;
  next_company uuid;
begin
  -- Serialize account lifecycle and role changes, including demotions of two admins.
  perform pg_catalog.pg_advisory_xact_lock(714261, 1);

  if not exists (
    select 1 from public.users
    where id = p_actor and role = 'SUPERADMIN' and is_active
  ) then
    raise exception 'ACCOUNT_FORBIDDEN';
  end if;

  -- Auth updates can fire the email sync trigger, so always lock Auth before the profile.
  select * into auth_target from auth.users where id = p_target for update;
  select * into target from public.users where id = p_target for update;
  if target.id is null or auth_target.id is null then
    raise exception 'ACCOUNT_NOT_FOUND';
  end if;

  next_role := p_values->>'role';
  if p_action in ('deactivate', 'delete')
     or (p_action = 'role' and next_role is distinct from 'SUPERADMIN') then
    if p_actor = p_target then
      raise exception 'ACCOUNT_SELF';
    end if;
    if target.role = 'SUPERADMIN' and target.is_active and not exists (
      select 1 from public.users
      where id <> p_target and role = 'SUPERADMIN' and is_active
    ) then
      raise exception 'ACCOUNT_LAST_ADMIN';
    end if;
  end if;

  case p_action
    when 'profile' then
      update public.users set
        first_name = nullif(btrim(p_values->>'firstName'), ''),
        last_name = nullif(btrim(p_values->>'lastName'), ''),
        username = nullif(btrim(p_values->>'username'), ''),
        updated_at = now()
      where id = p_target;
    when 'role' then
      if next_role is null or next_role not in (
        'TECNICO', 'AUDITOR', 'PROVEEDOR', 'SUPERVISOR', 'SUPERADMIN'
      ) then
        raise exception 'ACCOUNT_INVALID_ROLE';
      end if;
      next_company := nullif(p_values->>'companyId', '')::uuid;
      if next_role = 'PROVEEDOR' and not exists (
        select 1 from public.company where id = next_company
      ) then
        raise exception 'ACCOUNT_INVALID_COMPANY';
      end if;
      target := pg_catalog.jsonb_populate_record(target, pg_catalog.jsonb_build_object('role', next_role));
      update public.users set role = target.role,
        id_company = case when next_role = 'PROVEEDOR' then next_company else null end,
        updated_at = now() where id = p_target;
    when 'deactivate' then
      -- Update both account layers atomically. Supabase Auth evaluates banned_until at login.
      update auth.users set banned_until = now() + interval '100 years', updated_at = now()
      where id = p_target;
      delete from auth.sessions where user_id = p_target;
      update public.users set is_active = false, updated_at = now() where id = p_target;
    when 'activate' then
      update auth.users set banned_until = null, updated_at = now() where id = p_target;
      update public.users set is_active = true, updated_at = now() where id = p_target;
    when 'revoke', 'email' then
      -- Supabase removes sessions on sign-out and cascades their refresh tokens.
      delete from auth.sessions where user_id = p_target;
    when 'delete' then
      if auth_target.last_sign_in_at is not null
         or exists (select 1 from auth.sessions where user_id = p_target) then
        raise exception 'ACCOUNT_HAS_HISTORY';
      end if;

      -- Check foreign keys before deletion, including CASCADE and SET NULL references.
      -- The parent rows are locked so matching FK inserts cannot race this check.
      for link in
        select c.conrelid::regclass as relation, a.attname as reference_column
        from pg_catalog.pg_constraint c
        join pg_catalog.pg_attribute a
          on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
        join pg_catalog.pg_attribute parent
          on parent.attrelid = c.confrelid and parent.attnum = c.confkey[1]
        where c.contype = 'f' and pg_catalog.cardinality(c.conkey) = 1
          and parent.attname = 'id'
          and c.confrelid in ('public.users'::regclass, 'auth.users'::regclass)
          and c.conrelid not in ('public.users'::regclass, 'auth.identities'::regclass)
      loop
        execute format('select exists (select 1 from %s where %I = $1)',
          link.relation, link.reference_column) into in_use using p_target;
        if in_use then
          raise exception 'ACCOUNT_HAS_HISTORY';
        end if;
      end loop;

      if exists (
        select 1 from storage.objects o
        where o.owner_id = p_target::text or o.owner = p_target
      ) then
        raise exception 'ACCOUNT_HAS_HISTORY';
      end if;
      delete from public.users where id = p_target;
      delete from auth.users where id = p_target;
    else
      raise exception 'ACCOUNT_ACTION_INVALID';
  end case;

  insert into public.gema_account_history (actor_id, target_id, action)
  values (p_actor, p_target, p_action);
end;
$$;

revoke all on function public.gema_manage_account(uuid, uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.gema_manage_account(uuid, uuid, text, jsonb)
  to service_role;

create function public.gema_web_session_is_active(p_user uuid, p_session text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from auth.sessions s
    where s.id = case when p_session ~* '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
      then p_session::uuid end
      and s.user_id = p_user
      and (s.not_after is null or s.not_after > now())
  );
$$;

revoke all on function public.gema_web_session_is_active(uuid, text)
  from public, anon, authenticated;
grant execute on function public.gema_web_session_is_active(uuid, text) to service_role;
