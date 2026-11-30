alter table public.users
  add column archived_at timestamptz,
  add constraint gema_archived_account_inactive
    check (archived_at is null or not is_active);

alter table public.gema_account_history
  drop constraint gema_account_history_action_check,
  add constraint gema_account_history_action_check check (action in (
    'create', 'profile', 'email', 'role', 'activate', 'deactivate', 'revoke',
    'delete', 'password', 'assign_property', 'remove_property', 'archive', 'restore'
  ));

alter function public.gema_manage_account(uuid, uuid, text, jsonb)
  rename to gema_manage_unarchived_account;
revoke execute on function public.gema_manage_unarchived_account(uuid, uuid, text, jsonb)
  from service_role;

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
begin
  perform pg_catalog.pg_advisory_xact_lock(714261, 1);
  if not exists (
    select 1 from public.users
    where id = p_actor and role = 'SUPERADMIN' and is_active
  ) then
    raise exception 'ACCOUNT_FORBIDDEN';
  end if;

  -- Match the lock order used by Auth and the existing account procedure.
  perform 1 from auth.users where id = p_target for update;
  select * into target from public.users where id = p_target for update;
  if not found then
    raise exception 'ACCOUNT_NOT_FOUND';
  end if;

  if p_action = 'archive' then
    if target.is_active then
      raise exception 'ACCOUNT_MUST_BE_INACTIVE';
    end if;
    if target.archived_at is not null then return; end if;

    update auth.users
      set banned_until = greatest(banned_until, now() + interval '100 years'),
          updated_at = now()
      where id = p_target;
    delete from auth.sessions where user_id = p_target;
    update public.users set archived_at = now(), updated_at = now()
      where id = p_target;
  elsif p_action = 'restore' then
    if target.archived_at is null then return; end if;

    update public.users set archived_at = null, updated_at = now()
      where id = p_target;
  else
    if target.archived_at is not null then
      raise exception 'ACCOUNT_ARCHIVED';
    end if;
    perform public.gema_manage_unarchived_account(p_actor, p_target, p_action, p_values);
    return;
  end if;

  insert into public.gema_account_history (actor_id, target_id, action)
    values (p_actor, p_target, p_action);
end;
$$;

revoke all on function public.gema_manage_account(uuid, uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.gema_manage_account(uuid, uuid, text, jsonb)
  to service_role;
