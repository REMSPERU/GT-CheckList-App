CREATE OR REPLACE FUNCTION public.get_operation_report(p_property uuid, p_day date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    where c.property_id = p_property and c.work_day = coalesce(p_day, public.operation_display_day(p_property))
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
        'pending', p_day is null and not exists (
        select from public.operation_calendar
        where work_day=public.operation_work_day(statement_timestamp())
      ),
        'version', c.config_version, 'hvac', c.plan, 'units', coalesce((
          -- La pertenencia proviene del cierre. No usar los vínculos actuales ni el último envío del día.
          with members as materialized (
            select l.key, l.value->>'vrf' system_id, r.respuestas_json->'vrf' recorded,
                   r.id response_id, r.respuestas_json->>'sync_batch_id' batch
            from jsonb_each(c.leaves) l
            left join public.checklist_response r on r.id=(l.value#>>'{reading,id}')::uuid
              and r.equipo_id=l.key::uuid
            where l.value->>'vrf' is not null
          ), recorded_units as (
            select b.system_id::text system_id, unit->>'id' response_id, unit
            from (select distinct system_id,batch from members where batch is not null) m
            join gema_internal.vrf_runs b on b.system_id=m.system_id::uuid and b.id=case
              when m.batch ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then m.batch::uuid end
            cross join lateral jsonb_array_elements(b.units) unit
          )
          select jsonb_agg(u.item || jsonb_build_object('type_name',t.nombre) ||
            case when m.key is not null or t.abreviatura='VRF' then jsonb_build_object('vrf',jsonb_strip_nulls(jsonb_build_object(
              'id',m.system_id,'number',s.num,'prefix',upper(trim(p.code)),
              'outside',coalesce((ru.unit->>'out')::boolean,e.equipment_detail->>'tipo'='condensador'),
              'principal',m.recorded->>'principal'=u.item->>'id',
              'blocked',m.recorded->>'principal_down'='true',
              'individual',ru.unit->'percent','state',ru.unit->'status',
              'currentCode',nullif(e.codigo,u.item->>'code')
            ))) else '{}'::jsonb end order by u.ord)
          from jsonb_array_elements(c.result->'units') with ordinality u(item,ord)
          left join public.equipos e on e.id = (u.item->>'id')::uuid
            and e.id_property = c.property_id
          left join public.equipamentos t on t.id = e.id_equipamento
          left join members m on m.key=u.item->>'id'
          left join gema_internal.vrf_systems s on s.site=c.property_id and s.checklist_id=m.system_id::uuid
          left join public.properties p on p.id=s.site
          left join recorded_units ru on ru.system_id=m.system_id and ru.response_id=m.response_id::text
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
$function$;
