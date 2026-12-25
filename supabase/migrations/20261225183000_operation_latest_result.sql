-- Only the last revision of a day can represent that day. A real 0 % is
-- eligible. Keep the latest empty snapshot if no day has a result yet.
create index operation_closures_with_result
  on public.operation_closures(property_id,work_day desc,revision desc)
  where result->>'percent' is not null;

create function public.operation_display_day(p_property uuid)
returns date language sql stable security invoker set search_path='' as $$
  select coalesce((
    select c.work_day from public.operation_closures c
    where c.property_id=p_property
      and c.work_day<=public.operation_work_day(statement_timestamp())
      and c.result->>'percent' is not null
      and not exists (
        select from public.operation_closures newer
        where newer.property_id=c.property_id and newer.work_day=c.work_day
          and newer.revision>c.revision
      )
    order by c.work_day desc,c.revision desc limit 1
  ),(
    select max(c.work_day) from public.operation_closures c
    where c.property_id=p_property
      and c.work_day<=public.operation_work_day(statement_timestamp())
  ))
$$;
revoke all on function public.operation_display_day(uuid) from public,anon,authenticated;

create or replace function public.get_gema_property_indicators(p_property uuid default null)
returns table(property_id uuid, percent numeric, assessed_assets integer, hvac_assets integer,
              coverage numeric, basis text, snapshot jsonb)
language sql stable security definer set search_path='' as $$
  with current_result as (
    select latest.* from public.properties p
    cross join lateral (
      select c.property_id,c.work_day,c.revision,c.result,c.config_version,c.recorded_at,c.plan,c.correction
      from public.operation_closures c where c.property_id=p.id
        and c.work_day=public.operation_display_day(p.id)
      order by c.work_day desc,c.revision desc limit 1
    ) latest
    where p.is_active and (p_property is null or p.id=p_property)
      and (select public.get_user_role()) in ('SUPERADMIN','SUPERVISOR','AUDITOR','TECNICO')
      and public.can_read_property(p.id)
  )
  select c.property_id,(c.result->>'percent')::numeric,(c.result->>'assessed')::int,
    (c.result->>'assets')::int,(c.result->>'coverage')::numeric,'weight'::text,
    jsonb_build_object('day',c.work_day,'revision',c.revision,'version',c.config_version,
      'previous',c.work_day<public.operation_work_day(statement_timestamp()),
      'pending',not exists (
        select from public.operation_calendar
        where work_day=public.operation_work_day(statement_timestamp())
      ),
      'at',c.recorded_at,'hvac',null,'units','[]'::jsonb)
    -- The gallery needs the count, never the inventory in the list response.
    || case when (select public.get_user_role())='SUPERADMIN'
       then jsonb_build_object('down_assets', (
         select count(*) from jsonb_array_elements(c.result->'units') u
         where u->>'state'='down'
       ))
       else '{}'::jsonb end
    || case when p_property is not null and (select public.get_user_role())='SUPERADMIN'
       then jsonb_build_object('hvac',c.plan,'units',c.result->'units','correction',c.correction)
       else '{}'::jsonb end
  from current_result c
$$;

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

create or replace function public.get_operation_timeline(p_property uuid, p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'day', c.work_day, 'revision', c.revision, 'computed', c.recorded_at,
    'percent', c.result->'percent', 'coverage', c.result->'coverage',
    'assessed', c.result->'assessed', 'assets', c.result->'assets',
    'reconstructed', c.result @> '{"reconstructed":true}'::jsonb,
    'working_day', coalesce(
      o.is_working_day, x.is_working_day,
      (select bool_or(extract(isodow from c.work_day)::int = any(coalesce(s.work_days, cfg.work_days)))
       from public.checklist_schedules s
       where s.property_id=c.property_id and s.is_active and s.start_date<=c.work_day
         and (s.end_date is null or s.end_date>=c.work_day)),
      extract(isodow from c.work_day)::int = any(cfg.work_days), true
    ),
    -- Use the local registration day, including late uploads and component readings.
    'has_activity', exists (
      select 1 from jsonb_each(c.leaves) l(k,v)
      where l.v->'reading'->>'score' is not null
        and ((l.v->'reading'->>'submitted')::timestamptz at time zone 'America/Lima')::date = c.work_day
    ),
    'technician_id', cr.user_created,
    'sync_batch_id', nullif(cr.respuestas_json->>'sync_batch_id',''),
    'technician', coalesce(nullif(trim(concat_ws(' ',u.first_name,u.last_name)),''),u.username),
    'asset_id', cr.equipo_id, 'location', cr.equipo_ubicacion,
    'observed', cr.total_observed,
    'correction', c.correction
  ) order by c.work_day desc, c.revision desc), '[]'::jsonb)
  from public.operation_closures c
    left join public.checklist_response cr on cr.id = (c.correction->>'response')::uuid
    left join public.users u on u.id = cr.user_created
  left join public.operation_day_overrides o on o.property_id=c.property_id and o.work_day=c.work_day
  left join public.checklist_workday_exceptions x on x.exception_date=c.work_day
  left join public.checklist_workday_config cfg on true
  where c.property_id = p_property and c.work_day between p_from and p_to
    and c.work_day <= public.operation_work_day(statement_timestamp())
    and (select public.get_user_role()) = 'SUPERADMIN'
    and (select public.can_read_property(p_property))
    and exists (select 1 from public.properties p where p.id = p_property and p.is_active)
$$;
revoke all on function public.get_operation_timeline(uuid,date,date) from public,anon;
grant execute on function public.get_operation_timeline(uuid,date,date) to authenticated;
notify pgrst, 'reload schema';
