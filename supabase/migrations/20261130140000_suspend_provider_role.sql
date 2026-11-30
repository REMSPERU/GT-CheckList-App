-- Serialize with the account lifecycle and keep existing provider attribution.
select pg_catalog.pg_advisory_xact_lock(714261, 1);

update auth.users a
set banned_until = greatest(a.banned_until, now() + interval '100 years'),
    updated_at = now()
where exists (
  select 1 from public.users u where u.id = a.id and u.role = 'PROVEEDOR'
);

delete from auth.sessions s
using public.users u
where u.id = s.user_id and u.role = 'PROVEEDOR';

update public.users
set is_active = false, updated_at = now()
where role = 'PROVEEDOR' and is_active;

create function public.gema_enforce_provider_suspension()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.role = 'PROVEEDOR' then
    if tg_op = 'INSERT' then
      raise exception 'ACCOUNT_ROLE_SUSPENDED';
    end if;
    if old.role is distinct from new.role or new.is_active then
      raise exception 'ACCOUNT_ROLE_SUSPENDED';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.gema_enforce_provider_suspension()
  from public, anon, authenticated;

create trigger gema_enforce_provider_suspension
before insert or update of role, is_active on public.users
for each row execute function public.gema_enforce_provider_suspension();
