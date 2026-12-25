-- At launch operation_calendar marked the previous day as processed without
-- capturing it. Recover ONE initial result per property from actual checklists.
-- Keep the real reconstruction time, plan/version and source readings. No
-- pre-existing day, calendar marker or checklist is modified.
do $initial$
declare
  anchor_day date;
  candidate record;
  completed uuid;
  d date;
  cutoff timestamptz;
begin
  perform pg_advisory_xact_lock(122016,1);
  select min(work_day) into anchor_day from public.operation_calendar;
  if anchor_day is null or anchor_day>public.operation_work_day(statement_timestamp()) then
    return;
  end if;

  -- A response can remain valid through the last day of its period.
  -- Match the actual schedule (including its anchor) and never carry it
  -- past the end of a period. Monthly periods have at most 31 days.
  for candidate in
    select distinct e.id_property as site, cr.period_start+n as work_day
    from public.checklist_response cr
    join public.equipos e on e.id=cr.equipo_id and e.id_equipamento=cr.equipamento_id
    join public.properties p on p.id=e.id_property and p.is_active
    join public.checklist_schedules s on s.property_id=e.id_property
      and s.equipamento_id=cr.equipamento_id and s.is_active
      and (cr.checklist_schedule_id is null or cr.checklist_schedule_id=s.id)
    cross join lateral generate_series(0,least(30,anchor_day-cr.period_start)) n
    where cr.extraordinary_assignment_id is null and cr.period_start is not null
      and cr.submitted_at >= cr.period_start::timestamp at time zone 'America/Lima'
      and (cr.submitted_at at time zone 'America/Lima')::date<=cr.period_start+n
      and (
        (s.frequency=cr.frequency and (s.end_date is null or s.end_date>=cr.period_start+n)
          and public.operation_period(cr.period_start+n,s.start_date,s.frequency)=cr.period_start)
        -- A schedule may have changed since submission. In that case only
        -- the actual day of a linked, in-period observation is certain.
        or (cr.checklist_schedule_id=s.id
          and (cr.submitted_at at time zone 'America/Lima')::date=cr.period_start+n
          and public.operation_period(cr.period_start+n,cr.period_start,cr.frequency)=cr.period_start)
      )
      and public.operation_reading(cr)->>'score' is not null
      and not exists (select from public.operation_closures c where c.property_id=e.id_property)
    order by site,work_day desc
  loop
    if candidate.site=completed then continue; end if;
    d:=candidate.work_day;
    cutoff:=(d+1)::timestamp at time zone 'America/Lima';

    -- Same leaf and scoring rules as operation_close. Include late uploads
    -- already received before the initial import, preserving both timestamps.
    insert into public.operation_closures(property_id,work_day,revision,config_version,plan,leaves,result)
    with targets as (
      select a.*,coalesce(c.id,a.asset_id) leaf,coalesce(c.id_equipamento,a.type_id) leaf_type,
        coalesce(c.codigo,a.codigo) leaf_code
      from public.operability_shares a
      join public.equipos root on root.id=a.asset_id
      left join public.equipos c on c.checklist_parent_id=a.asset_id and c.id_property=a.property_id
        and c.id_equipamento is not null and upper(coalesce(c.estatus,''))<>'INACTIVO'
        and (c.created_at is null or c.created_at<cutoff)
      where a.property_id=candidate.site and (root.created_at is null or root.created_at<cutoff)
    ), scheduled as (
      select t.*,s.id schedule,s.frequency,
        case when s.start_date<=d and (s.end_date is null or s.end_date>=d)
          then public.operation_period(d,s.start_date,s.frequency) end period
      from targets t left join public.checklist_schedules s on s.property_id=t.property_id
        and s.equipamento_id=t.leaf_type and s.is_active
    ), frozen as (
      select a.property_id,jsonb_object_agg(a.leaf::text,jsonb_build_object(
        'root',a.asset_id,'code',a.codigo,'leafCode',a.leaf_code,'type',a.leaf_type,
        'family',a.family,'system',a.system_name,'group',a.group_name,'weight',a.weight,
        'schedule',a.schedule,'frequency',coalesce(r.frequency,a.frequency),
        'period',coalesce(r.period_start,a.period),'reading',r.reading)) leaves
      from scheduled a left join lateral (
        select public.operation_reading(cr) reading,cr.frequency,cr.period_start
        from public.checklist_response cr
        where cr.equipo_id=a.leaf and cr.equipamento_id=a.leaf_type
          and cr.extraordinary_assignment_id is null
          and (cr.checklist_schedule_id is null or cr.checklist_schedule_id=a.schedule)
          and ((cr.period_start=a.period and cr.frequency=a.frequency)
            or (cr.checklist_schedule_id=a.schedule
              and (cr.submitted_at at time zone 'America/Lima')::date=d
              and public.operation_period(d,cr.period_start,cr.frequency)=cr.period_start))
          and cr.submitted_at>=cr.period_start::timestamp at time zone 'America/Lima'
          and cr.submitted_at<cutoff and cr.created_at<=statement_timestamp()
        order by cr.submitted_at desc,cr.id desc limit 1
      ) r on true group by a.property_id
    ), scored as materialized (
      select property_id,leaves,public.operation_result(leaves) as result from frozen
    )
    select f.property_id,d,1,coalesce(w.version,0),h.plan,f.leaves,
      f.result || '{"reconstructed":true}'::jsonb
    from scored f left join public.checklist_weights w on w.property_id=f.property_id
    left join public.checklist_hvac_requirements h on h.property_id=f.property_id
    where f.result->>'percent' is not null
    on conflict do nothing;
    if found then completed:=candidate.site; end if;
  end loop;
end $initial$;
