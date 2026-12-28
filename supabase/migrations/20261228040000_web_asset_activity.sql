-- Una lectura por petición. PostgREST valida el JWT y la sesión se comprueba
-- de nuevo en la misma transacción que el rol y el historial.
create or replace function public.gema_web_asset_activity(
  ref uuid default null,
  filters jsonb default null
) returns json
language plpgsql stable security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null or not public.gema_web_session_is_active(actor, auth.jwt()->>'session_id')
    or not exists (
      select 1 from public.users u join auth.users a on a.id=u.id
      where u.id=actor and u.is_active and u.role='SUPERADMIN'
        and a.deleted_at is null and (a.banned_until is null or a.banned_until <= now())
    )
  then
    raise insufficient_privilege using message='Acceso denegado';
  end if;

  -- El exportador masivo sigue usando la API del servidor.
  if filters is not null and (
    jsonb_typeof(filters) <> 'object' or coalesce((filters->>'size')::int,0) not between 1 and 12
    or (ref is not null and (filters->>'asset')::uuid is distinct from ref)
  ) then
    raise invalid_parameter_value using message='Página de historial no válida';
  end if;
  return json_build_object(
    'link', case when ref is not null then public.gema_asset_link(ref) end,
    'journal', case when filters is not null then public.gema_asset_journal(filters) end
  );
end;
$$;
revoke all on function public.gema_web_asset_activity(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.gema_web_asset_activity(uuid,jsonb) to authenticated;
notify pgrst, 'reload schema';
