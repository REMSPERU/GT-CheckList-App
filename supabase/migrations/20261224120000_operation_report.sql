-- The gallery stays on the latest closure. Only the full admin view needs
-- historical results and the response IDs for the evaluated assets.
create or replace function public.get_operation_report(p_property uuid, p_day date default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  with days as materialized (
    select distinct c.work_day
    from public.operation_closures c
    where c.property_id = p_property
      and c.work_day <= public.operation_work_day(statement_timestamp())
      and (select public.get_user_role()) = 'SUPERADMIN'
      and (select public.can_read_property(p_property))
      and exists (select 1 from public.properties p where p.id = p_property and p.is_active)
  ), chosen as (
    select c.* from public.operation_closures c join days d using (work_day)
    where c.property_id = p_property and (p_day is null or c.work_day = p_day)
    order by c.work_day desc, c.revision desc limit 1
  )
  select jsonb_build_object(
    'days', coalesce((select jsonb_agg(work_day order by work_day desc) from days), '[]'::jsonb),
    'metrics', (select jsonb_build_object(
      'property_id', c.property_id, 'percent', c.result->'percent',
      'assessed_assets', c.result->'assessed', 'hvac_assets', c.result->'assets',
      'coverage', c.result->'coverage', 'basis', 'weight',
      'snapshot', jsonb_build_object(
        'day', c.work_day, 'revision', c.revision, 'at', c.recorded_at,
        'pending', p_day is null and c.work_day < public.operation_work_day(statement_timestamp()),
        'version', c.config_version, 'hvac', c.plan, 'units', coalesce((
          -- Only the display name is live. Keep the original order and closure metrics.
          select jsonb_agg(u.item || jsonb_build_object('type_name', t.nombre) order by u.ord)
          from jsonb_array_elements(c.result->'units') with ordinality u(item,ord)
          left join public.equipos e on e.id = (u.item->>'id')::uuid
            and e.id_property = c.property_id
          left join public.equipamentos t on t.id = e.id_equipamento
        ), '[]'::jsonb),
        'correction', c.correction,
        'changes', coalesce((
          select jsonb_agg(jsonb_build_object(
            'revision', r.revision, 'computed', r.recorded_at,
            'percent', r.result->'percent', 'technician_id', cr.user_created,
            'sync_batch_id', nullif(cr.respuestas_json->>'sync_batch_id',''),
          'technician', coalesce(nullif(trim(concat_ws(' ',u.first_name,u.last_name)),''),u.username),
          'asset_id', cr.equipo_id, 'location', cr.equipo_ubicacion,
          'observed', cr.total_observed,
          'correction', r.correction
          ) order by r.revision)
          from public.operation_closures r
          left join public.checklist_response cr on cr.id = (r.correction->>'response')::uuid
          left join public.users u on u.id = cr.user_created
          where r.property_id = c.property_id and r.work_day = c.work_day
            and r.revision > 1
        ), '[]'::jsonb),
        'readings', coalesce((
          select jsonb_agg(jsonb_build_object(
            'asset', l.v->>'root', 'code', l.v->>'leafCode',
            'response', l.v->'reading'->>'id', 'location', cr.equipo_ubicacion,
            'submitted', l.v->'reading'->'submitted', 'score', l.v->'reading'->'score'
          ) order by l.v->>'leafCode', l.k)
          from jsonb_each(c.leaves) l(k,v)
          left join public.checklist_response cr on cr.id = (l.v->'reading'->>'id')::uuid
            and cr.equipo_id = l.k::uuid
          where l.v->'reading'->>'score' is not null and l.v->'reading'->>'id' is not null
        ), '[]'::jsonb)
      )
    ) from chosen c)
  )
$$;
revoke all on function public.get_operation_report(uuid,date) from public, anon;
grant execute on function public.get_operation_report(uuid,date) to authenticated;
notify pgrst, 'reload schema';
