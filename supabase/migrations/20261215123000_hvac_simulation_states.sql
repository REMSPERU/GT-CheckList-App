-- Read only the latest operational state per leaf asset. No response payloads,
-- photo references or coordinates are exposed to the simulator.
create function public.get_hvac_simulation_states(p_property uuid) returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare result jsonb;
begin
  if public.get_user_role() is distinct from 'SUPERADMIN' then
    raise insufficient_privilege;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'code', root.codigo, 'root', root.id, 'state', last_check.state,
    'submitted_at', last_check.submitted_at
  )), '[]'::jsonb)
  into result
  from public.equipos root
  join public.properties p on p.id=root.id_property and p.is_active
  left join public.equipos child on child.checklist_parent_id=root.id
    and child.id_property=root.id_property and child.id_equipamento is not null
    and upper(coalesce(child.estatus,''))<>'INACTIVO'
  left join lateral (
    select r.submitted_at, r.respuestas_json::jsonb->'resumen'->>'estado_operatividad' state
    from public.checklist_response r
    where r.equipo_id=coalesce(child.id,root.id)
      and r.equipamento_id=coalesce(child.id_equipamento,root.id_equipamento)
    order by r.submitted_at desc,r.id desc limit 1
  ) last_check on true
  where root.id_property=p_property and root.checklist_parent_id is null
    and root.codigo is not null and upper(coalesce(root.estatus,''))<>'INACTIVO';
  return result;
end;
$$;

revoke all on function public.get_hvac_simulation_states(uuid) from public,anon;
grant execute on function public.get_hvac_simulation_states(uuid) to authenticated;
