-- El panel web solo consulta y configura. El registro agrupado queda interno
-- hasta que se implemente y autorice el flujo de los técnicos en la app.
alter function public.gema_vrf_checklist(uuid, integer, jsonb) set schema gema_internal;
revoke all on function gema_internal.gema_vrf_checklist(uuid, integer, jsonb)
  from public, anon, authenticated, service_role;

create function public.gema_vrf_checklist(p uuid, n integer, cmd jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(cmd->>'action','read') not in ('read','principal','schedule','inherit')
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
