-- Una obligación por sistema. Cada unidad mantiene su propia respuesta y QR.
alter table gema_internal.vrf_systems add column checklist_id uuid not null default gen_random_uuid() unique,
 add column principal uuid references public.equipos(id);
create table gema_internal.vrf_runs(
 id uuid primary key, system_id uuid not null references gema_internal.vrf_systems(checklist_id),
 lead_response uuid not null unique, actor uuid not null, submitted timestamptz not null,
 schedule uuid not null, frequency text not null, period_start date not null, seq int not null,
 score numeric not null, units jsonb not null, unique(system_id,schedule,frequency,period_start,seq));
create table gema_internal.vrf_drafts(
 system_id uuid references gema_internal.vrf_systems(checklist_id), actor uuid,
 signature text not null, answers jsonb not null, saved timestamptz default now(), primary key(system_id,actor));
revoke all on gema_internal.vrf_runs,gema_internal.vrf_drafts from public,anon,authenticated;
create view gema_internal.vrf_groups as
 select s.site,s.num,s.name,s.checklist_id,
 case when count(*) filter(where e.equipment_detail->>'tipo'='evaporador_interior')>0 then
 case when count(*) filter(where e.equipment_detail->>'tipo'='condensador')=1
 then min(e.id::text) filter(where e.equipment_detail->>'tipo'='condensador')::uuid
 when bool_or(e.id=s.principal and e.equipment_detail->>'tipo'='condensador') then s.principal end end lead_id
 from gema_internal.vrf_systems s join gema_internal.vrf_links l using(site,num)
 join public.equipos e on e.id=l.asset and not gema_internal.retired(e.estatus)
 where not s.removed group by s.site,s.num;
revoke all on gema_internal.vrf_groups from public,anon,authenticated;

-- Congelar la composición de los periodos ya cerrados antes de cambiar relaciones.
create function gema_internal.vrf_before_change() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform public.operation_finish_due();
 perform public.compliance_finish_due();
 return null;
end $$;
create trigger vrf_freeze before insert or update or delete on gema_internal.vrf_links
 for each statement execute function gema_internal.vrf_before_change();
create trigger vrf_freeze_system before update on gema_internal.vrf_systems
 for each statement execute function gema_internal.vrf_before_change();
CREATE OR REPLACE FUNCTION public.compliance_live_slots(p_property uuid, p_day date, p_received_before timestamp with time zone)
 RETURNS TABLE(property_id uuid, property_name text, system_id uuid, specialty text, category text, component text, root_id uuid, asset_id uuid, code text, frequency text, period_start date, deadline timestamp without time zone, seq integer, response_id uuid, submitted timestamp without time zone, submitted_day date, status text, closed boolean, schedule_id uuid, type_id uuid, tz text, workdays date[], window_start time without time zone, window_end time without time zone)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  range_start timestamptz := p_day::timestamp at time zone 'America/Lima';
  cutoff timestamptz := least(statement_timestamp(),
    ((p_day+1)::timestamp at time zone 'America/Lima') - interval '1 microsecond');
begin
  -- The global report also traverses properties with no active schedule.
  if not exists (
    select from public.checklist_schedules s where s.property_id=p_property and s.is_active
      and s.start_date<=p_day and (s.end_date is null or s.end_date>=p_day)
  ) then return; end if;
  return query
  with active_assets as materialized (
    -- Evaluate access and catalog membership once for the selected property.
    select e.id,e.id_equipamento,e.checklist_parent_id,e.codigo::text code,e.created_at
    from public.equipos e
    where e.id_property=p_property and upper(coalesce(e.estatus,'')) not in ('INACTIVO','DADO DE BAJA')
      and e.id_equipamento is not null and (e.created_at is null or e.created_at<=cutoff)
  ), inventory as materialized (
    select i.asset_id,i.group_name from public.operability_inventory i where i.property_id=p_property
  ), targets as materialized (
    -- A split has two checklists but only one physical asset and one code.
    select s.id schedule_id,b.name::text property_name,sys.id system_id,sys.nombre::text specialty,
      coalesce(o.id,s.id) rule_id,coalesce(o.frequency,s.frequency) frequency,
      greatest(s.start_date,o.frequency_anchor) start_date,s.end_date,
      coalesce(o.work_days::integer[],s.work_days) work_days,
      -- Sixteen is the maximum expansion radius. The calendar key partitions
      -- the days into their actual lengths, including February and the 31st.
      case when coalesce(o.frequency,s.frequency)='QUINCENAL' then 16
        else coalesce(public.checklist_override_span(o.frequency),s.execution_range_days) end execution_range_days,
      s.occurrences_per_day,coalesce(o.window_start,s.window_start) window_start,
      coalesce(o.window_end,s.window_end) window_end,
      coalesce(nullif(s.timezone,''),'America/Lima') tz,
      coalesce(i.group_name,t.nombre)::text category,
      case when root.id<>e.id then target.nombre::text end component,
      coalesce(v.checklist_id,root.id) root_id,coalesce(v.name,root.code) code,coalesce(v.checklist_id,e.id) asset_id,e.id_equipamento type_id,e.created_at
    from public.checklist_schedules s
    join public.properties b on b.id=s.property_id and b.is_active
    join active_assets e on e.id_equipamento=s.equipamento_id
    left join public.checklist_overrides_on(p_day) o on o.schedule_id=s.id and o.equipo_id=e.id
    join active_assets root on root.id=coalesce(e.checklist_parent_id,e.id)
    join public.equipamentos target on target.id=e.id_equipamento
    left join gema_internal.vrf_groups v on v.lead_id=e.id and v.site=p_property
    join public.equipamentos t on t.id=root.id_equipamento
    join public.sistemas sys on sys.id=t.id_sistema and sys.activo is not false
    left join inventory i on i.asset_id=root.id
    where s.property_id=p_property and s.is_active
      and s.start_date<=p_day and (s.end_date is null or s.end_date>=p_day)
      and (target.abreviatura is distinct from 'VRF' or v.lead_id is not null) and not exists (select from active_assets child where child.checklist_parent_id=e.id)
  ), schedules as materialized (
    -- Expand the calendar once per distinct rule, not for every unmodified asset.
    select distinct on (t.rule_id) t.rule_id id,t.frequency,t.start_date,t.end_date,t.work_days,
      t.execution_range_days,t.occurrences_per_day,t.window_start,t.window_end,t.tz
    from targets t
  ), calendar as materialized (
    -- Include both ends of any window overlapping the report (max 31 days).
    select s.id,d.day,public.operation_period(d.day,s.start_date,s.frequency) period_start,
      s.execution_range_days
    from schedules s
    cross join lateral generate_series(1-s.execution_range_days,s.execution_range_days-1) n
    cross join lateral (select p_day+n as day) d
    left join public.checklist_property_days pd on pd.exception_date=d.day and pd.property_id=p_property
    left join public.checklist_workday_exceptions ex on ex.exception_date=d.day
    left join public.checklist_workday_config cfg on cfg.id='00000000-0000-0000-0000-000000000001'
    where d.day>=s.start_date and (s.end_date is null or d.day<=s.end_date)
      and coalesce(pd.is_working_day, ex.is_working_day is not false
      and case when s.work_days is not null then extract(isodow from d.day)::int=any(s.work_days)
        else coalesce(ex.is_working_day,extract(isodow from d.day)::int=any(coalesce(cfg.work_days,array[1,2,3,4,5]))) end)
  ), windows as (
    select a.id,a.period_start,min(a.day) first_day,max(a.day) last_day,array_agg(a.day order by a.day) workdays
    from calendar a where a.day<a.period_start+a.execution_range_days
    group by a.id,a.period_start
  ), periods as materialized (
    -- A holiday inside an open window does not erase the remaining tasks.
    -- A future window only appears after its first working day and opening time.
    select s.id,w.period_start,w.workdays,s.frequency,s.occurrences_per_day,
      s.tz,s.window_start,s.window_end,(w.last_day+s.window_end) at time zone s.tz due_at
    from windows w join schedules s on s.id=w.id
    where (w.first_day+s.window_start) at time zone s.tz<=cutoff
      and (w.last_day+s.window_end) at time zone s.tz>=range_start
  ), responses as materialized (
    -- Rank submitted responses once, not once per expected checklist.
    select p.id,t.asset_id equipo_id,p.period_start,r.id response_id,
      r.submitted_at at time zone 'America/Lima' submitted,
      row_number() over(partition by p.id,t.asset_id,p.period_start order by r.submitted_at,r.id) seq,
      (r.submitted_at at time zone p.tz)::date=any(p.workdays)
        and (r.submitted_at at time zone p.tz)::time between p.window_start and p.window_end timely
    from public.checklist_response r
    left join gema_internal.vrf_runs run on run.lead_response=r.id
    join targets t on t.asset_id=coalesce(run.system_id,r.equipo_id) and t.type_id=r.equipamento_id
      and (r.checklist_schedule_id=t.schedule_id or r.checklist_schedule_id is null)
    join periods p on p.id=t.rule_id and p.frequency=r.frequency and case
      when p.frequency='QUINCENAL' then (r.submitted_at at time zone p.tz)::date
        between greatest(p.period_start,t.start_date) and least(public.checklist_fortnight_end(p.period_start),t.end_date)
      else p.period_start=r.period_start end
    where r.extraordinary_assignment_id is null and r.submitted_at<=cutoff
      and r.submitted_at>=p.period_start::timestamp at time zone p.tz
      and (p_received_before is null or r.created_at<p_received_before)
      and (r.frequency='QUINCENAL' or r.period_start between p_day-30 and p_day)
  )
  select p_property,t.property_name,t.system_id,t.specialty,t.category,t.component,t.root_id,
    t.asset_id,t.code,p.frequency,p.period_start,p.due_at at time zone 'America/Lima',
    n.seq,r.response_id,r.submitted,r.submitted::date,
    case when r.response_id is null then case when p.due_at<cutoff then 'overdue' else 'pending' end
      when r.timely then 'on_time' else 'late' end,
    p.due_at<cutoff,t.schedule_id,t.type_id,p.tz,p.workdays,p.window_start,p.window_end
  from targets t join periods p on p.id=t.rule_id
  cross join lateral generate_series(1,p.occurrences_per_day) n(seq)
  left join responses r on r.id=p.id and r.period_start=p.period_start
    and r.equipo_id=t.asset_id and r.seq=n.seq
  where t.created_at is null or t.created_at<=least(p.due_at,cutoff);
end;
$function$;
CREATE OR REPLACE FUNCTION public.preview_property_checklist_slots(p_property uuid, p_from date, p_to date, p_until time without time zone)
 RETURNS TABLE(property_id uuid, property_name text, system_id uuid, specialty text, category text, component text, root_id uuid, asset_id uuid, code text, frequency text, period_start date, deadline timestamp without time zone, seq integer, response_id uuid, submitted timestamp without time zone, submitted_day date, status text, closed boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  range_start timestamptz;
  cutoff timestamptz;
begin
  if public.get_user_role() is distinct from 'SUPERADMIN' then
    raise insufficient_privilege;
  end if;
  if p_property is null or p_from is null or p_to is null
     or not isfinite(p_from) or not isfinite(p_to)
     or p_to < p_from or p_to > (now() at time zone 'America/Lima')::date
     or p_from < p_to - 365 then
    raise invalid_parameter_value;
  end if;

  range_start := p_from::timestamp at time zone 'America/Lima';
  cutoff := least(now(), (p_to+p_until) at time zone 'America/Lima');

  return query
  with schedules as materialized (
    select s.id,p.name::text property_name,s.equipamento_id,s.frequency,s.start_date,s.end_date,s.work_days,
      s.occurrences_per_day,s.execution_range_days,s.window_start,s.window_end,
      coalesce(nullif(s.timezone,''),'America/Lima') tz,
      case s.frequency when 'DIARIA' then 1 when 'INTERDIARIA' then 2
        when 'SEMANAL' then 7 when 'QUINCENAL' then 15 end stride
    from public.checklist_schedules s
    join public.properties p on p.id=s.property_id and p.is_active
    where s.property_id=p_property and s.is_active
      and s.start_date<=p_to and (s.end_date is null or s.end_date>=p_from)
  ), active_assets as materialized (
    -- Evaluate access and catalog membership once for the selected property.
    select e.id,e.id_equipamento,e.checklist_parent_id,e.codigo::text code,e.created_at
    from public.equipos e
    where e.id_property=p_property and upper(coalesce(e.estatus,''))<>'INACTIVO'
      and e.id_equipamento is not null
  ), inventory as materialized (
    select i.asset_id,i.group_name from public.operability_inventory i where i.property_id=p_property
  ), targets as materialized (
    -- A split has two checklists but only one physical asset and one code.
    select s.id schedule_id,s.property_name,sys.id system_id,sys.nombre::text specialty,
      coalesce(i.group_name,t.nombre)::text category,
      case when root.id<>e.id then target.nombre::text end component,
      coalesce(v.checklist_id,root.id) root_id,coalesce(v.name,root.code) code,coalesce(v.checklist_id,e.id) asset_id,e.id_equipamento type_id,e.created_at
    from schedules s
    join active_assets e on e.id_equipamento=s.equipamento_id
    join active_assets root on root.id=coalesce(e.checklist_parent_id,e.id)
    join public.equipamentos target on target.id=e.id_equipamento
    left join gema_internal.vrf_groups v on v.lead_id=e.id and v.site=p_property
    join public.equipamentos t on t.id=root.id_equipamento
    join public.sistemas sys on sys.id=t.id_sistema and sys.activo is not false
    left join inventory i on i.asset_id=root.id
    where (target.abreviatura is distinct from 'VRF' or v.lead_id is not null) and not exists (select from active_assets child where child.checklist_parent_id=e.id)
  ), calendar as (
    -- Include both ends of any window overlapping the report (max 31 days).
    select s.id,d.day,s.start_date,s.stride,s.execution_range_days,
      case when s.frequency='MENSUAL' then
        (extract(year from d.day)::int-extract(year from s.start_date)::int)*12
        + extract(month from d.day)::int-extract(month from s.start_date)::int
      end month_offset
    from schedules s
    cross join lateral generate_series(-30,p_to-p_from+30) n
    cross join lateral (select p_from+n as day) d
    left join public.checklist_workday_exceptions ex on ex.exception_date=d.day
    left join public.checklist_workday_config cfg on cfg.id='00000000-0000-0000-0000-000000000001'
    where d.day>=s.start_date and (s.end_date is null or d.day<=s.end_date)
      and ex.is_working_day is not false
      and case when s.work_days is not null then extract(isodow from d.day)::int=any(s.work_days)
        else coalesce(ex.is_working_day,extract(isodow from d.day)::int=any(coalesce(cfg.work_days,array[1,2,3,4,5]))) end
  ), anchored as (
    select id,day,execution_range_days,
      case when stride is not null then day-mod(day-start_date,stride)
        when day>=(start_date+make_interval(months=>month_offset))::date
          then (start_date+make_interval(months=>month_offset))::date
        else (start_date+make_interval(months=>month_offset-1))::date
      end period_start
    from calendar
  ), windows as (
    select a.id,a.period_start,min(a.day) first_day,max(a.day) last_day,array_agg(a.day) workdays
    from anchored a where a.day<a.period_start+a.execution_range_days
    group by a.id,a.period_start
  ), periods as materialized (
    -- A holiday inside an open window does not erase the remaining tasks.
    -- A future window only appears after its first working day and opening time.
    select s.id,w.period_start,w.workdays,s.frequency,s.occurrences_per_day,
      s.tz,s.window_start,s.window_end,(w.last_day+s.window_end) at time zone s.tz due_at
    from windows w join schedules s on s.id=w.id
    where (w.first_day+s.window_start) at time zone s.tz<=cutoff
      and (w.last_day+s.window_end) at time zone s.tz>=range_start
  ), responses as materialized (
    -- Rank submitted responses once, not once per expected checklist.
    select p.id,t.asset_id equipo_id,p.period_start,r.id response_id,
      r.submitted_at at time zone 'America/Lima' submitted,
      row_number() over(partition by p.id,t.asset_id,p.period_start order by r.submitted_at,r.id) seq,
      (r.submitted_at at time zone p.tz)::date=any(p.workdays)
        and (r.submitted_at at time zone p.tz)::time between p.window_start and p.window_end timely
    from public.checklist_response r
    left join gema_internal.vrf_runs run on run.lead_response=r.id
    join targets t on t.asset_id=coalesce(run.system_id,r.equipo_id) and t.type_id=r.equipamento_id
      and (r.checklist_schedule_id=t.schedule_id or r.checklist_schedule_id is null)
    join periods p on p.id=t.schedule_id and p.frequency=r.frequency and p.period_start=r.period_start
    where r.extraordinary_assignment_id is null and r.submitted_at<=cutoff
      and r.period_start between p_from-30 and p_to
  )
  select p_property,t.property_name,t.system_id,t.specialty,t.category,t.component,t.root_id,
    t.asset_id,t.code,p.frequency,p.period_start,p.due_at at time zone 'America/Lima',
    n.seq,r.response_id,r.submitted,r.submitted::date,
    case when r.response_id is null then case when p.due_at<cutoff then 'overdue' else 'pending' end
      when r.timely then 'on_time' else 'late' end,
    p.due_at<cutoff
  from targets t join periods p on p.id=t.schedule_id
  cross join lateral generate_series(1,p.occurrences_per_day) n(seq)
  left join responses r on r.id=p.id and r.period_start=p.period_start
    and r.equipo_id=t.asset_id and r.seq=n.seq
  where t.created_at is null or t.created_at<=least(p.due_at,cutoff);
end;
$function$;
CREATE OR REPLACE FUNCTION public.compliance_reconcile(r checklist_response)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  local_time timestamp := r.submitted_at at time zone 'America/Lima';
  target public.compliance_slots%rowtype;
  prior public.compliance_closures%rowtype;
  incoming text;
  removed text;
  was_active boolean;
begin
  if r.extraordinary_assignment_id is not null or local_time::date<r.period_start then return; end if;

  for target in
    select s.* from public.compliance_slots s
    where s.asset_id=coalesce((select system_id from gema_internal.vrf_runs where lead_response=r.id),r.equipo_id) and s.period_start=r.period_start
      and s.revision=1 and s.seq=1 and s.work_day>=local_time::date
      and s.type_id=r.equipamento_id and s.frequency=r.frequency
      and (r.checklist_schedule_id is null or s.schedule_id=r.checklist_schedule_id)
    order by s.work_day
  loop
    select * into strict prior from public.compliance_closures c
    where c.property_id=target.property_id and c.work_day=target.work_day
    order by revision desc limit 1;

    incoming:=case
      when (r.submitted_at at time zone target.tz)::date=any(target.workdays)
       and (r.submitted_at at time zone target.tz)::time between target.window_start and target.window_end
      then 'on_time' else 'late' end;

    -- Only the first N ordinary responses count (N = occurrences at close).
    -- If accepted, a new reading displaces the last occurrence or a vacancy.
    with current_slots as materialized (
      select distinct on (s.seq) s.*
      from public.compliance_slots s
      where s.property_id=target.property_id and s.work_day=target.work_day
        and s.asset_id=target.asset_id and s.period_start=target.period_start
      order by s.seq,s.revision desc
    ), ranked as (
      select a.*,row_number() over(order by a.submitted,a.response_id) seq
      from (
        select s.response_id,s.submitted,s.status from current_slots s where s.response_id is not null
        union all
        select r.id,local_time,incoming
        where not exists(select from current_slots s where s.response_id=r.id)
      ) a
    ), changes as (
      insert into public.compliance_slots(
        property_id,work_day,revision,property_name,system_id,specialty,category,component,
        root_id,asset_id,code,frequency,period_start,deadline,seq,response_id,submitted,
        status,closed,schedule_id,type_id,tz,workdays,window_start,window_end
      )
      select s.property_id,s.work_day,prior.revision+1,s.property_name,s.system_id,s.specialty,
        s.category,s.component,s.root_id,s.asset_id,s.code,s.frequency,s.period_start,s.deadline,
        s.seq,a.response_id,a.submitted,a.status,s.closed,s.schedule_id,s.type_id,s.tz,
        s.workdays,s.window_start,s.window_end
      from current_slots s join ranked a on a.seq=s.seq
      where a.response_id is distinct from s.response_id
      returning seq
    )
    select s.status,s.submitted::date=target.work_day into removed,was_active
    from current_slots s join changes c on c.seq=s.seq order by s.seq desc limit 1;
    if not found then continue; end if;

    if local_time::date=target.work_day then
      prior.has_activity:=true;
    elsif was_active then
      select exists (
        select from (
          select distinct on (s.asset_id,s.period_start,s.seq) s.submitted from public.compliance_slots s
          where s.property_id=target.property_id and s.work_day=target.work_day
          order by s.asset_id,s.period_start,s.seq,s.revision desc
        ) latest where latest.submitted::date=target.work_day
      ) into prior.has_activity;
    end if;

    insert into public.compliance_closures(
      property_id,work_day,revision,on_time,late,pending,overdue,working_day,has_activity,correction
    ) values (
      target.property_id,target.work_day,prior.revision+1,
      prior.on_time+(incoming='on_time')::int-(removed='on_time')::int,
      prior.late+(incoming='late')::int-(removed='late')::int,
      prior.pending-(removed='pending')::int,prior.overdue-(removed='overdue')::int,
      prior.working_day,prior.has_activity,
      jsonb_build_object('reason','late_sync','code',target.code,'root_id',target.root_id,
        'response',r.id,'submitted',r.submitted_at,'received',r.created_at,
        'technician',r.user_created,'batch',nullif(r.respuestas_json->>'sync_batch_id',''))
    );
  end loop;
end $function$;
CREATE OR REPLACE FUNCTION public.compliance_close(d date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  cutoff timestamptz := (d+1)::timestamp at time zone 'America/Lima';
begin
  if d is null or not isfinite(d) or cutoff>statement_timestamp() then
    raise invalid_parameter_value;
  end if;
  insert into public.compliance_calendar values(d) on conflict do nothing;
  if not found then return; end if;

  with scheduled as materialized (
    select s.property_id,coalesce(
      bool_or(extract(isodow from d)::int=any(coalesce(o.work_days::integer[],s.work_days,cfg.work_days))),true
    ) working_day
    from public.checklist_schedules s
    join public.equipos e on e.id_property=s.property_id and e.id_equipamento=s.equipamento_id
      and upper(coalesce(e.estatus,'')) not in ('INACTIVO','DADO DE BAJA')
      and not exists (select from public.equipos child where child.checklist_parent_id=e.id
        and child.id_property=e.id_property and child.id_equipamento is not null
        and upper(coalesce(child.estatus,'')) not in ('INACTIVO','DADO DE BAJA'))
    left join public.checklist_overrides_on(d) o on o.schedule_id=s.id and o.equipo_id=e.id
    left join public.checklist_workday_config cfg on cfg.id='00000000-0000-0000-0000-000000000001'
    where (not exists(select from public.equipamentos t where t.id=e.id_equipamento and t.abreviatura='VRF') or exists(select from gema_internal.vrf_groups g where g.lead_id=e.id)) and s.is_active and s.property_id is not null and s.start_date<=d
      and (s.end_date is null or s.end_date>=d)
    group by s.property_id
  ), frozen as (
    insert into public.compliance_slots(
      property_id,work_day,revision,property_name,system_id,specialty,category,component,
      root_id,asset_id,code,frequency,period_start,deadline,seq,response_id,submitted,
      status,closed,schedule_id,type_id,tz,workdays,window_start,window_end
    )
    select l.property_id,d,1,l.property_name,l.system_id,l.specialty,l.category,l.component,
      l.root_id,l.asset_id,l.code,l.frequency,l.period_start,l.deadline,l.seq,l.response_id,
      l.submitted,l.status,l.closed,l.schedule_id,l.type_id,l.tz,l.workdays,l.window_start,l.window_end
    from scheduled s
    cross join lateral public.compliance_live_slots(s.property_id,d,cutoff) l
    returning property_id,status,submitted
  )
  insert into public.compliance_closures(
    property_id,work_day,revision,on_time,late,pending,overdue,working_day,has_activity
  )
  select f.property_id,d,1,
    count(*) filter(where f.status='on_time'),count(*) filter(where f.status='late'),
    count(*) filter(where f.status='pending'),count(*) filter(where f.status='overdue'),
    s.working_day,count(*) filter(where f.submitted::date=d)>0
  from frozen f join scheduled s using(property_id)
  group by f.property_id,s.working_day;
end $function$;
CREATE OR REPLACE FUNCTION public.checklist_schedule_targets(p_types uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(property_id uuid, property_name text, equipamento_id uuid, type_name text, assets integer, template text, rule jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with active as materialized (
    select e.id, e.id_property, e.id_equipamento, e.checklist_parent_id
    from public.equipos e
    where upper(coalesce(e.estatus, '')) not in ('INACTIVO','DADO DE BAJA')
      and (select public.get_user_role()::text) = 'SUPERADMIN'
  ), counts as (
    select e.id_property, e.id_equipamento, count(*)::integer as total
    from active e
    where e.id_equipamento is not null
      and (not exists(select from public.equipamentos t where t.id=e.id_equipamento and t.abreviatura='VRF')
        or exists(select from gema_internal.vrf_groups g where g.lead_id=e.id))
      and (p_types is null or e.id_equipamento = any(p_types))
      and not exists (select from active c where c.checklist_parent_id=e.id and c.id_equipamento is not null)
      and (e.checklist_parent_id is null or exists (
        select from active parent where parent.id=e.checklist_parent_id and parent.id_property=e.id_property))
    group by e.id_property, e.id_equipamento
  ), schedules as (
    select s.* from public.checklist_schedules s
    where p_types is null or s.equipamento_id = any(p_types)
  )
  select p.id, p.name::text, t.id, t.nombre::text, coalesce(c.total,0),
    case when exists (select 1 from public.current_checklist_property_templates x
        where x.property_id=p.id and x.equipamento_id=t.id and jsonb_array_length(x.questions)>0)
      then 'property'
      when exists (select 1 from public.preguntas_equipamento q where q.equipamento_id=t.id and q.activa)
      then 'general' else 'missing' end,
    case when s.id is not null then jsonb_build_object(
      'id',s.id,'updated_at',s.updated_at,'frequency',s.frequency,'occurrences_per_day',s.occurrences_per_day,
      'work_days',s.work_days,'window_start',s.window_start,'window_end',s.window_end,
      'start_date',s.start_date,'end_date',s.end_date,'is_active',s.is_active
    ) end
  from counts c full join schedules s
    on c.id_property=s.property_id and c.id_equipamento=s.equipamento_id
  join public.properties p on p.id=coalesce(c.id_property,s.property_id) and p.is_active
  join public.equipamentos t on t.id=coalesce(c.id_equipamento,s.equipamento_id)
  where (select public.get_user_role()::text)='SUPERADMIN'
$function$;
CREATE OR REPLACE FUNCTION public.operation_close(d date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare cutoff timestamptz := (d+1)::timestamp at time zone 'America/Lima';
begin
  if cutoff>statement_timestamp() or d is null then raise invalid_parameter_value; end if;
  insert into public.operation_calendar values(d) on conflict do nothing;
  if not found then return; end if;

  insert into public.operation_closures(property_id,work_day,revision,config_version,plan,leaves,result)
  with targets as (
    select a.*,coalesce(c.id,a.asset_id) leaf,coalesce(c.id_equipamento,a.type_id) leaf_type,
      coalesce(c.codigo,a.codigo) leaf_code
    from public.operability_shares a
    join public.equipos root on root.id=a.asset_id
    left join public.equipos c on c.checklist_parent_id=a.asset_id and c.id_property=a.property_id
      and c.id_equipamento is not null and upper(coalesce(c.estatus,'')) not in ('INACTIVO','DADO DE BAJA')
      and (c.created_at is null or c.created_at<cutoff)
    where root.created_at is null or root.created_at<cutoff
  ), scheduled as (
    select t.*,vg.checklist_id vrf,s.id schedule,coalesce(o.frequency,s.frequency) frequency,
      greatest(s.start_date,o.frequency_anchor) effective_start,
      public.operation_period(d,greatest(s.start_date,o.frequency_anchor),coalesce(o.frequency,s.frequency)) period
    from targets t
    left join gema_internal.vrf_links vl on vl.asset=t.leaf
    left join gema_internal.vrf_groups vg on vg.site=vl.site and vg.num=vl.num
    left join public.checklist_schedules s on s.property_id=t.property_id
      and s.equipamento_id=t.leaf_type and s.is_active
      and s.start_date<=d and (s.end_date is null or s.end_date>=d)
    left join public.checklist_overrides_on(d) o on o.schedule_id=s.id and o.equipo_id=coalesce(vg.lead_id,t.leaf)
  ), frozen as (
    select a.property_id,jsonb_object_agg(a.leaf::text,jsonb_build_object(
      'vrf',a.vrf,'root',a.asset_id,'code',a.codigo,'leafCode',a.leaf_code,'type',a.leaf_type,
      'family',a.family,'system',a.system_name,'group',a.group_name,'weight',a.weight,
      'schedule',a.schedule,'frequency',a.frequency,'period',a.period,'reading',r.reading)) leaves
    from scheduled a left join lateral (
      select public.operation_reading(cr) reading from public.checklist_response cr
      where (cr.respuestas_json->'vrf'->>'system' is not distinct from a.vrf::text)
        and cr.equipo_id=a.leaf and cr.equipamento_id=a.leaf_type and case
          when a.frequency='QUINCENAL' then (cr.submitted_at at time zone 'America/Lima')::date
            between greatest(a.period,a.effective_start) and public.checklist_fortnight_end(a.period)
          else cr.period_start=a.period end
        and cr.frequency=a.frequency and cr.extraordinary_assignment_id is null
        and (cr.checklist_schedule_id is null or cr.checklist_schedule_id=a.schedule)
        and cr.submitted_at>=a.period::timestamp at time zone 'America/Lima'
        and cr.submitted_at<cutoff and cr.created_at<cutoff
      order by cr.submitted_at desc,cr.id desc limit 1
    ) r on true group by a.property_id
  )
  select p.id,d,1,coalesce(w.version,0),h.plan,coalesce(f.leaves,'{}'::jsonb),
    public.operation_result(coalesce(f.leaves,'{}'::jsonb))
  from public.properties p left join frozen f on f.property_id=p.id
  left join public.checklist_weights w on w.property_id=p.id
  left join public.checklist_hvac_requirements h on h.property_id=p.id where p.is_active;
end $function$;
CREATE OR REPLACE FUNCTION public.operation_reading(r checklist_response)
 RETURNS jsonb
 LANGUAGE sql
 STABLE STRICT
 SET search_path TO ''
AS $function$
  with q as (select r.respuestas_json->'resumen' v),
  data as (select case when r.respuestas_json->'vrf'->>'principal_down'='true' then 'inoperativo' else v->>'estado_operatividad' end status,
    case when jsonb_typeof(v->'ponderado_total')='number' then (v->>'ponderado_total')::numeric end total,
    case when jsonb_typeof(v->'puntaje_obtenido')='number' then (v->>'puntaje_obtenido')::numeric end earned from q)
  select jsonb_build_object('id',r.id,'submitted',r.submitted_at,'received',r.created_at,
    'status',status,'score',case when status='inoperativo' then 0 when status='stand_by' then 100
      when total>0 and earned between 0 and total then 100*earned/total end)
  from data
$function$;
CREATE OR REPLACE FUNCTION public.operation_reconcile(r checklist_response)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  prior public.operation_closures%rowtype;
  k text:=r.equipo_id::text;
  leaf jsonb;
  updated jsonb;
  reading jsonb:=public.operation_reading(r);
begin
  for prior in
    select most_recent.* from (
      select distinct on (c.property_id,c.work_day) c.*
      from public.operation_closures c
      where c.work_day >= (r.submitted_at at time zone 'America/Lima')::date
        and c.work_day < r.period_start+31
      order by c.property_id,c.work_day,c.revision desc
    ) most_recent where most_recent.leaves ? k
  loop
    leaf:=prior.leaves->k;
    if (leaf->>'vrf' is distinct from r.respuestas_json->'vrf'->>'system')
       or (leaf->>'period')::date is distinct from r.period_start
       or leaf->>'frequency' is distinct from r.frequency
       or (leaf->>'type')::uuid is distinct from r.equipamento_id
       or (r.checklist_schedule_id is not null and (leaf->>'schedule')::uuid is distinct from r.checklist_schedule_id)
       or r.submitted_at < r.period_start::timestamp at time zone 'America/Lima'
       or ((leaf->'reading'->>'submitted')::timestamptz,(leaf->'reading'->>'id')::uuid)
          >= (r.submitted_at,r.id)
    then continue; end if;
    updated:=jsonb_set(prior.leaves,array[k,'reading'],reading);
    insert into public.operation_closures(property_id,work_day,revision,config_version,plan,leaves,result,correction)
    values(prior.property_id,prior.work_day,prior.revision+1,prior.config_version,prior.plan,updated,
      public.operation_result(updated),jsonb_build_object(
        'reason','late_sync','code',leaf->>'leafCode','response',r.id,
        'submitted',r.submitted_at,'received',r.created_at,'previous',prior.result->'percent'));
  end loop;
end $function$;
create or replace function public.gema_vrf_checklist(p uuid,n integer,cmd jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_actor uuid:=auth.uid(); role_name text:=public.get_user_role()::text;
 stamp timestamptz:=statement_timestamp(); today date:=(stamp at time zone 'America/Lima')::date;
 g gema_internal.vrf_groups; typ uuid; building text; rule record; schedule public.checklist_schedules;
 act text:=coalesce(cmd->>'action','read'); qs jsonb; members jsonb; signature_key text;
 answers jsonb:=cmd->'answers'; batch uuid:=gen_random_uuid(); lead_response uuid:=gen_random_uuid();
 item jsonb; body jsonb; note text; state text; lines jsonb; total numeric; earned numeric; bad integer;
 down boolean; score numeric:=0; records jsonb:='[]'; response uuid; done integer:=0;
 hist jsonb; started timestamptz; draft jsonb; reason text; f text; start_t time; end_t time; choice uuid;
begin
 if coalesce(role_name,'') not in ('SUPERADMIN','SUPERVISOR','AUDITOR') or not public.can_read_property(p)
 or not public.gema_web_session_is_active(v_actor,auth.jwt()->>'session_id')
 or not exists(select from auth.users where id=v_actor and deleted_at is null and (banned_until is null or banned_until<=now()))
 or (act<>'read' and role_name='AUDITOR') then raise insufficient_privilege; end if;
 select name into strict building from public.properties where id=p and is_active;
 select id into strict typ from public.equipamentos where abreviatura='VRF';
 if act<>'read' then
  perform pg_advisory_xact_lock(hashtextextended('vrf:'||p::text,0));
  perform 1 from public.equipos e join gema_internal.vrf_links l on l.asset=e.id where l.site=p and l.num=n order by e.id for share of e;
 end if;
 if act='principal' then
  choice:=(cmd->>'id')::uuid;
  if role_name<>'SUPERADMIN' or not exists(select from gema_internal.vrf_links l join public.equipos e on e.id=l.asset
   where l.site=p and l.num=n and e.id=choice and e.equipment_detail->>'tipo'='condensador') then raise exception 'Selecciona un condensador del sistema.'; end if;
  update gema_internal.vrf_systems set principal=choice where site=p and num=n;
  insert into gema_internal.vrf_events(site,num,asset,actor,description) select p,n,id,v_actor,'Condensador principal · '||codigo from public.equipos where id=choice;
 end if;
 select * into g from gema_internal.vrf_groups where site=p and num=n;
 if not found then raise exception 'Añade unidades al sistema.'; end if;
 if act in ('schedule','inherit') then
  if role_name<>'SUPERADMIN' or g.lead_id is null then raise insufficient_privilege;end if;
  select * into schedule from public.checklist_schedules where property_id=p and equipamento_id=typ for update;
  if act='inherit' then
   if schedule.id is null then raise exception 'Falta una programación del inmueble.';end if;
   perform public.save_checklist_schedule_override(schedule.id,g.lead_id);
  else
   f:=cmd->>'frequency';start_t:=(cmd->>'start')::time; end_t:=(cmd->>'end')::time;
   if f not in ('DIARIA','INTERDIARIA','SEMANAL','QUINCENAL','MENSUAL') or f is null or start_t is null or end_t is null or start_t>=end_t then raise exception 'Revisa la frecuencia y el horario.';end if;
   if schedule.id is null then
    insert into public.checklist_schedules(property_id,equipamento_id,frequency,occurrences_per_day,window_start,window_end,timezone,start_date,is_active,created_by,updated_by,execution_range_days)
     values(p,typ,f,1,start_t,end_t,'America/Lima',today,true,v_actor,v_actor,public.checklist_override_span(f));
   else
    if not schedule.is_active then raise exception 'Activa la programación en el inmueble.'; end if;
    perform public.save_checklist_schedule_override(schedule.id,g.lead_id,f,start_t,end_t);
   end if;
  end if;
 end if;
 select * into schedule from public.checklist_schedules where property_id=p and equipamento_id=typ;
 select questions into qs from public.current_checklist_property_templates where property_id=p and equipamento_id=typ;
 if qs is null then
  select jsonb_agg(jsonb_build_object('id',id,'text',pregunta,'weight',coalesce(ponderado,1)) order by orden) into qs
  from public.preguntas_equipamento where equipamento_id=typ and activa;
 end if;
 select jsonb_agg(jsonb_build_object('id',e.id,'code',e.codigo,'ordinal',vn.ordinal,'place',e.ubicacion,'out',e.equipment_detail->>'tipo'='condensador',
 'questions',coalesce((select jsonb_agg(q order by ord) from jsonb_array_elements(qs) with ordinality a(q,ord)
  where not ((q->>'id')::uuid=any(e.checklist_excluded_question_ids))),'[]'::jsonb)) order by (e.id=g.lead_id) desc,e.codigo)
 into members from gema_internal.vrf_links l join public.equipos e on e.id=l.asset
 left join gema_internal.vrf_numbers vn on vn.site=l.site and vn.asset=l.asset and vn.kind=e.equipment_detail->>'tipo' where l.site=p and l.num=n;
 if act in ('inherit','schedule') then stamp:=clock_timestamp(); end if;
 select * into rule from public.validate_checklist_schedule(p,typ,stamp,g.lead_id);
 select count(*) into done from gema_internal.vrf_runs where system_id=g.checklist_id and vrf_runs.schedule=rule.schedule_id
 and frequency=rule.frequency and period_start=rule.period_start;
 reason:=case when g.lead_id is null then 'Revisa el condensador principal y los evaporadores.'
 when not rule.has_schedule then 'Sin programación activa'
 when rule.period_start is null then rule.reason
 when done>=rule.occurrences_per_day then 'Periodo completado'
 when not rule.allowed and rule.current_count<rule.occurrences_per_day then rule.reason
 when exists(select from jsonb_array_elements(members) m where jsonb_array_length(m->'questions')=0) then 'Faltan preguntas aplicables. Revisa la plantilla del inmueble.' end;
 signature_key:=md5(jsonb_build_array(g.checklist_id,g.lead_id,rule.schedule_id,rule.frequency,rule.period_start,rule.window_start,rule.window_end,done,members)::text);
 if act in ('draft','submit') then
  if reason is not null then raise exception '%',reason;end if;
  if cmd->>'version' is distinct from signature_key then raise exception 'Cambió el sistema o el periodo. Vuelve a abrir el checklist.';end if;
  if jsonb_typeof(answers) is distinct from 'object' or length(answers::text)>1000000
    or exists(select from jsonb_each(answers) a where jsonb_typeof(a.value)<>'object'
     or not exists(select from jsonb_array_elements(members) m where m->>'id'=a.key)) then raise exception 'Respuestas inválidas.';end if;
  if act='draft' then
   insert into gema_internal.vrf_drafts values(g.checklist_id,v_actor,signature_key,answers,stamp)
    on conflict(system_id,actor) do update set signature=excluded.signature,answers=excluded.answers,saved=case when vrf_drafts.signature=excluded.signature then vrf_drafts.saved else excluded.saved end;
   return jsonb_build_object('saved',true);
  end if;
  select saved into started from gema_internal.vrf_drafts where system_id=g.checklist_id and actor=v_actor and signature=signature_key;
  down:=coalesce(answers->g.lead_id::text->>'status'='inoperativo',false);
  for item in select value from jsonb_array_elements(members) loop
   body:=answers->(item->>'id'); state:=body->>'status'; note:=nullif(trim(body->>'note'),'');
   if state is null or state not in ('operativo','stand_by','inoperativo') or (state='inoperativo' and note is null) then raise exception 'Completa el estado y motivo de %.',item->>'code';end if;
   lines:='[]';total:=0;earned:=0;bad:=0;
   if state='operativo' then
    if exists(select from jsonb_array_elements(item->'questions') q where jsonb_typeof(body->'items'->(q->>'id')->'ok') is distinct from 'boolean'
     or ((body->'items'->(q->>'id')->>'ok')='false' and coalesce(trim(body->'items'->(q->>'id')->>'note'),'')='')) then raise exception 'Completa las preguntas y observaciones de %.',item->>'code';end if;
    select jsonb_agg(jsonb_build_object('pregunta_id',q->>'id','pregunta',q->>'text','ponderado',w,'orden',ord,'status_ok',ok,
     'observacion',case when not ok then a->>'note' end,'fotos','[]'::jsonb,'weight_unit','fraction') order by ord),
     sum(w),coalesce(sum(w) filter(where ok),0),count(*) filter(where not ok)
    into lines,total,earned,bad from jsonb_array_elements(item->'questions') with ordinality t(q,ord)
    cross join lateral (select body->'items'->(q->>'id') a) z
    cross join lateral (select (a->>'ok')::boolean ok,coalesce((q->>'weight')::numeric,1) w) b;
    if total<=0 then raise exception 'Revisa los pesos de la plantilla.';end if;
   end if;
   response:=case when (item->>'id')::uuid=g.lead_id then lead_response else gen_random_uuid() end;
   score:=score+case when down or state='inoperativo' then 0 when state='stand_by' then 100 else earned*100/total end;
   records:=records||jsonb_build_array(jsonb_build_object('id',response,'asset',item->>'id','ordinal',item->'ordinal','code',item->>'code','out',item->'out','principal',item->>'id'=g.lead_id::text,'status',state,'bad',bad,
    'percent',case when state='inoperativo' then 0 when state='stand_by' then 100 else round(earned*100/total,2) end));
   insert into public.checklist_response(id,user_created,equipamento_id,equipamento_nombre,equipo_id,equipo_codigo,equipo_ubicacion,building_name,
    frequency,period_start,period_end,respuestas_json,total_questions,total_ok,total_observed,form_started_at,submitted_at,checklist_schedule_id)
   values(response,v_actor,typ,'Sistemas VRV/VRF',(item->>'id')::uuid,item->>'code',item->>'place',building,
    rule.frequency,rule.period_start,rule.period_end,jsonb_build_object('version',1,'sync_batch_id',batch,
    'vrf',jsonb_build_object('system',g.checklist_id,'name',g.name,'principal',g.lead_id,'principal_down',down,'ordinal',item->'ordinal','number',g.num),
    'resumen',jsonb_build_object('total_ok',jsonb_array_length(lines)-bad,'total_fotos',0,'total_preguntas',jsonb_array_length(lines),
    'total_observadas',bad,'ponderado_total',total,'puntaje_obtenido',earned,'estado_operatividad',state,'comentario_operatividad',note),
    'respuestas',lines),jsonb_array_length(lines),jsonb_array_length(lines)-bad,bad,coalesce(started,stamp),stamp,rule.schedule_id);
  end loop;
  insert into gema_internal.vrf_runs values(batch,g.checklist_id,lead_response,v_actor,stamp,rule.schedule_id,rule.frequency,rule.period_start,done+1,round(score/jsonb_array_length(members),2),records);
  delete from gema_internal.vrf_drafts where system_id=g.checklist_id;
  return jsonb_build_object('saved',true);
 end if;
 select answers_d.answers into draft from gema_internal.vrf_drafts answers_d where system_id=g.checklist_id and answers_d.actor=auth.uid() and signature=signature_key;
 select jsonb_agg(to_jsonb(h) order by h.submitted desc) into hist from (
  select id,submitted,frequency,period_start,seq,vrf_runs.score,units from gema_internal.vrf_runs where system_id=g.checklist_id order by submitted desc limit 30
 ) h;
 return jsonb_build_object('typeId',typ,'building',building,'hasTemplate',exists(select from public.current_checklist_property_templates where property_id=p and equipamento_id=typ),'principal',g.lead_id,'members',members,'version',signature_key,'answers',coalesce(draft,'{}'),
 'reason',reason,'done',done,'rule',to_jsonb(rule),'base',schedule.id,'history',coalesce(hist,'[]'),
 'override',exists(select from public.checklist_overrides_on(today,stamp,schedule.id,g.lead_id) o where o.frequency is not null or o.window_start is not null or o.work_days is not null));
end $$;
-- Sin acceso web hasta instalar el contrato de lectura y configuración.
revoke all on function public.gema_vrf_checklist(uuid,integer,jsonb) from public,anon,authenticated,service_role;

-- Reemplazo explícito desde el diagrama. La baja común conserva su flujo de sugerencia.
create or replace function public.gema_vrf_replace(p uuid, old_unit uuid, replacement jsonb, expected text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 snap jsonb; current_unit jsonb; candidate jsonb; group_num integer; new_id uuid;
 lead uuid; previous uuid; source_id uuid; new_code text; series text; seq_text text;
 today date:=(now() at time zone 'America/Lima')::date;
begin
 if public.get_user_role() is distinct from 'SUPERADMIN' then raise insufficient_privilege; end if;
 -- Misma precedencia que bajas e inventario. Validar la versión bajo bloqueo.
 perform pg_advisory_xact_lock(hashtextextended('gema.asset.movements',0));
 snap:=public.gema_vrf(p,jsonb_build_object('version',expected));
 select x into current_unit from jsonb_array_elements(snap->'units') x where x->>'id'=old_unit::text;
 group_num:=nullif(current_unit->>'sys','')::integer;
 if group_num is null then raise exception 'La unidad ya no pertenece al sistema.'; end if;
 select g.lead_id,g.checklist_id into strict lead,source_id from gema_internal.vrf_groups g where g.site=p and g.num=group_num;
 if exists(select from gema_internal.vrf_drafts d where d.system_id=source_id
   and d.signature=public.gema_vrf_checklist(p,group_num)->>'version') then
   raise exception 'Hay un checklist en curso. Finaliza el registro antes del reemplazo.';
 end if;
 if replacement->>'id'='new' then
   series:=case when current_unit->>'kind'='condensador' then 'COND' else 'EVA' end;
   seq_text:=snap->'serials'->>series;
   new_code:=(snap->>'prefix')||'-VRV-'||series||'-'||lpad(seq_text,greatest(3,length(seq_text)),'0');
   snap:=public.gema_vrf(p,jsonb_build_object('version',expected,'units',jsonb_build_array(
      jsonb_build_object('id','local-new','code',new_code,'sys',group_num,'out',current_unit->>'kind'='condensador',
       'place',replacement->>'place','brand',replacement->>'brand','model',replacement->>'model'))));
   select x into strict candidate from jsonb_array_elements(snap->'units') x where x->>'code'=new_code;
 else
   select x into candidate from jsonb_array_elements(snap->'units') x where x->>'id'=replacement->>'id' and x->>'sys'=''
    and x->>'kind'=current_unit->>'kind' and nullif(trim(x->>'code'),'') is not null;
   if candidate is null then raise exception 'Elige otra unidad disponible del mismo tipo e inmueble.'; end if;
   snap:=public.gema_vrf(p,jsonb_build_object('version',expected,'units',jsonb_build_array(
       jsonb_build_object('id',candidate->>'id','sys',group_num))));
 end if;
 new_id:=(candidate->>'id')::uuid;
 select m.batch into previous from gema_internal.last_movement m where m.asset=old_unit;
 perform public.gema_move_assets(jsonb_build_object('action','Baja','reason','Reemplazo','date',today,
   'group',gen_random_uuid(),'items',jsonb_build_array(jsonb_build_object('id',old_unit,'previous',previous,
   'replacement',jsonb_build_object('id',new_id)))));
 if lead=old_unit then
   update gema_internal.vrf_systems set principal=new_id where site=p and num=group_num;
 end if;
 insert into gema_internal.vrf_events(site,num,asset,actor,description) select p,group_num,new_id,auth.uid(),
   'Reemplazo de '||(current_unit->>'code')||' por '||(candidate->>'code')||' · '||name
   from gema_internal.vrf_systems where site=p and num=group_num;
 return public.gema_vrf(p);
end $$;
revoke all on function public.gema_vrf_replace(uuid,uuid,jsonb,text) from public,anon;
grant execute on function public.gema_vrf_replace(uuid,uuid,jsonb,text) to authenticated;
notify pgrst,'reload schema';
