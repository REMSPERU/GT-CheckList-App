-- El servidor obtiene p_actor de la sesión verificada. Nunca recibe filas del navegador.
-- Una sola instantánea para permisos, activos, filtros y último movimiento visible.
create or replace function public.gema_auditor_inventory_export(p_actor uuid, p_title text, selection jsonb)
returns json language plpgsql stable security definer
set search_path = '' set plan_cache_mode = force_custom_plan as $$
declare
  allowed uuid[];
  requested uuid[];
  result json;
begin
  if p_title is null or p_title not in ('Vigentes','Bajas') or not exists (
    select from public.users where id=p_actor and role in ('AUDITOR','SUPERVISOR') and is_active
  ) then
    raise exception 'Exportación no autorizada.' using errcode='42501';
  end if;

  select array(select p.id from public.properties p
    where p.is_active and public.can_read_property(p.id,p_actor))
    into allowed;
  if cardinality(allowed)=0 then
    raise exception 'Sin inmuebles asignados.' using errcode='42501';
  end if;

  if selection ? 'ids' then
    select array(select v::uuid from jsonb_array_elements_text(selection->'ids') v)
      into requested;
  elsif p_title='Vigentes' and selection ? 'groups' then
    if exists (
      select from jsonb_to_recordset(selection->'groups') g(site uuid, kind uuid)
      where g.site is null or not (g.site=any(allowed))
    ) then
      raise exception 'Selección fuera de alcance.' using errcode='42501';
    end if;
    -- Usar el mismo índice y la misma búsqueda que el listado de vigentes.
    select array(
      select i.id
      from gema_internal.inventory_pick(
        gema_internal.inventory_text(trim(coalesce(selection->>'q',''))),
        array(select jsonb_array_elements_text(selection->'missing')), ''
      ) i
      join jsonb_to_recordset(selection->'groups') g(site uuid, kind uuid)
        on g.site=i.site and g.kind is not distinct from i.kind
    ) into requested;
  else
    raise exception 'Selección no válida.' using errcode='22023';
  end if;

  -- Comprobar el inmueble real del activo incluso cuando se seleccionó por grupo.
  -- No devolver relaciones, evidencias ni observaciones administrativas.
  select coalesce(json_agg(x),'[]'::json) into result from (
    select r.id, r."siteId", r.site, r.code, r.type, r.cat, r.floor, r.detail,
           r.brand, r.model, r.state,
           case when p_title='Bajas' and r.events->0 is not null then
             json_build_array(json_build_object(
               'action', r.events->0->>'action',
               'date', r.events->0->>'date',
               'reason', r.events->0->>'reason'
             )) end as events
    from gema_internal.inventory_rows r
    where r.id=any(requested) and r."siteId"=any(allowed)
      and (r.state='Programadas' or r.state=p_title)
  ) x;
  if json_array_length(result)<>cardinality(requested) then
    raise exception 'La selección cambió o ya no está autorizada.' using errcode='42501';
  end if;
  return result;
end $$;

revoke all on function public.gema_auditor_inventory_export(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.gema_auditor_inventory_export(uuid,text,jsonb) to service_role;
