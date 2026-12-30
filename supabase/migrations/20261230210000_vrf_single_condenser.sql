-- Validar la composición final. Un reemplazo vincula la unidad nueva
-- antes de retirar la anterior dentro de la misma transacción.
create function gema_internal.vrf_single_condenser() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists (
    select from gema_internal.vrf_links l join public.equipos e on e.id=l.asset
    where l.site=new.site and l.num=new.num and e.equipment_detail->>'tipo'='condensador'
    having count(*)>1 and bool_or(l.asset=new.asset)
  ) then
    raise exception 'Cada sistema VRV admite un solo condensador.' using errcode='23514';
  end if;
  return null;
end $$;
revoke all on function gema_internal.vrf_single_condenser() from public,anon,authenticated;
create constraint trigger vrf_single_condenser
after insert or update on gema_internal.vrf_links
deferrable initially deferred for each row execute function gema_internal.vrf_single_condenser();

create or replace function public.gema_vrf_checklist(p uuid, n integer, cmd jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if cmd->>'action'='principal' then
    raise exception 'Cada sistema VRV admite un solo condensador.' using errcode='22023';
  end if;
  if coalesce(cmd->>'action','read') not in ('read','schedule','inherit')
     or cmd ? 'answers' then
    raise exception 'Las respuestas se registran desde la app.' using errcode = '42501';
  end if;
  -- La función interna conserva los controles de sesión, inmueble y rol.
  return gema_internal.gema_vrf_checklist(p,n,cmd) - 'answers';
end;
$$;
revoke all on function public.gema_vrf_checklist(uuid, integer, jsonb) from public, anon;
grant execute on function public.gema_vrf_checklist(uuid, integer, jsonb) to authenticated;
notify pgrst, 'reload schema';
