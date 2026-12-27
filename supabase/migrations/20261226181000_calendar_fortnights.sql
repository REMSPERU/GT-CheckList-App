-- Calendar fortnights use the 1st and 16th as stable occurrence keys.
-- The schedule's effective dates and working calendar still gate participation.
create or replace function public.checklist_fortnight_end(d date) returns date
language sql immutable strict set search_path = '' as $$
  select case when extract(day from d)<=15 then date_trunc('month',d::timestamp)::date+14
    else (date_trunc('month',d::timestamp)+interval '1 month')::date-1 end
$$;
revoke all on function public.checklist_fortnight_end(date) from public,anon;
grant execute on function public.checklist_fortnight_end(date) to authenticated;

create or replace function public.operation_period(d date,anchor date,freq text) returns date
language sql immutable strict set search_path='' as $$
  with args as (
    select case freq when 'DIARIA' then 1 when 'INTERDIARIA' then 2
      when 'SEMANAL' then 7 end stride,
      (extract(year from d)::int-extract(year from anchor)::int)*12
      +extract(month from d)::int-extract(month from anchor)::int months
  )
  select case when d<anchor then null
    when freq='QUINCENAL' then date_trunc('month',d::timestamp)::date
      + case when extract(day from d)<=15 then 0 else 15 end
    when stride is not null then d-mod(d-anchor,stride)
    when freq='MENSUAL' then (anchor+make_interval(months=>months-
      case when d<(anchor+make_interval(months=>months))::date then 1 else 0 end))::date
    end from args
$$;

create or replace function public.validate_checklist_schedule(
  p_property_id uuid, p_equipamento_id uuid, p_submitted_at timestamptz default now(),
  p_equipo_id uuid default null
) returns table (
  has_schedule boolean,allowed boolean,reason text,schedule_id uuid,frequency text,
  occurrences_per_day integer,window_start time,window_end time,current_count integer,
  period_start date,period_end date
)
language plpgsql security definer set search_path='' as $$
declare
  base public.checklist_schedules%rowtype;
  change public.checklist_schedule_overrides%rowtype;
  local_ts timestamp;
  d date;
  working boolean;
  days integer[];
  span integer;
begin
  if p_submitted_at is null or not isfinite(p_submitted_at) then
    raise invalid_parameter_value;
  end if;
  if (current_setting('role',true)='authenticated' or auth.uid() is not null) and (
    coalesce(public.get_user_role()::text,'') not in ('TECNICO','AUDITOR','SUPERVISOR','SUPERADMIN')
    or not public.can_read_property(p_property_id)
  ) then raise insufficient_privilege; end if;
  if p_equipo_id is not null and not exists (
    select from public.equipos e where e.id=p_equipo_id and e.id_property=p_property_id
      and e.id_equipamento=p_equipamento_id
  ) then raise invalid_parameter_value; end if;

  select s.* into base from public.checklist_schedules s
  where s.property_id=p_property_id and s.equipamento_id=p_equipamento_id and s.is_active;
  has_schedule:=found;
  current_count:=0;
  if not has_schedule then
    allowed:=true;
    return next;
    return;
  end if;

  local_ts:=p_submitted_at at time zone coalesce(nullif(base.timezone,''),'America/Lima');
  d:=local_ts::date;
  if p_equipo_id is not null then
    select * into change from public.checklist_overrides_on(
      (p_submitted_at at time zone 'America/Lima')::date,p_submitted_at,base.id,p_equipo_id);
  end if;
  schedule_id:=base.id;
  frequency:=coalesce(change.frequency,base.frequency);
  occurrences_per_day:=base.occurrences_per_day;
  window_start:=coalesce(change.window_start,base.window_start);
  window_end:=coalesce(change.window_end,base.window_end);
  days:=coalesce(change.work_days::integer[],base.work_days);
  span:=coalesce(public.checklist_override_span(change.frequency),base.execution_range_days);

  select ex.is_working_day into working from public.checklist_workday_exceptions ex
  where ex.exception_date=d;
  if d<base.start_date then
    reason:='La programación aún no inicia.';
  elsif d>base.end_date then
    reason:='La programación ya venció.';
  elsif working is false or not (case when days is null then public.is_checklist_working_day(d)
    else extract(isodow from d)::integer=any(days) end) then
    reason:='Día no laborable para este checklist.';
  elsif local_ts::time not between window_start and window_end then
    reason:='El checklist está fuera del horario permitido.';
  else
    period_start:=public.operation_period(d,greatest(base.start_date,change.frequency_anchor),frequency);
    if period_start is null or (frequency<>'QUINCENAL' and d>=period_start+span) then
      reason:='El checklist no corresponde a este día.';
      period_start:=null;
    else
      period_end:=least(case when frequency='QUINCENAL'
        then public.checklist_fortnight_end(d) else period_start+span-1 end,base.end_date);
      -- A longer new cycle must not consume an occurrence in the preceding
      -- one. This is also the identity used by the two closure jobs.
      select count(*)::int into current_count
      from public.checklist_response r
      where r.extraordinary_assignment_id is null
        -- Existing responses may carry the former rolling key. Never use upload time.
        and case when r.frequency='QUINCENAL' then
          (r.submitted_at at time zone coalesce(nullif(base.timezone,''),'America/Lima'))::date
            between greatest(validate_checklist_schedule.period_start,base.start_date,change.frequency_anchor)
                and validate_checklist_schedule.period_end
          else r.period_start=validate_checklist_schedule.period_start end
        and r.frequency=validate_checklist_schedule.frequency
        and r.equipamento_id=base.equipamento_id
        and (r.checklist_schedule_id=base.id or r.checklist_schedule_id is null)
        and (r.equipo_id=p_equipo_id or (p_equipo_id is null and exists (
          select from public.equipos e where e.id=r.equipo_id and e.id_property=p_property_id
        )));
      if current_count>=occurrences_per_day then
        reason:='El activo alcanzó el límite de checklists del periodo.';
      end if;
    end if;
  end if;
  allowed:=reason is null;
  return next;
end $$;

create or replace function public.compliance_live_slots(
  p_property uuid, p_day date, p_received_before timestamptz
) returns table(
  property_id uuid, property_name text, system_id uuid, specialty text, category text,
  component text, root_id uuid, asset_id uuid, code text, frequency text, period_start date,
  deadline timestamp, seq integer, response_id uuid, submitted timestamp, submitted_day date,
  status text, closed boolean, schedule_id uuid, type_id uuid,
  tz text, workdays date[], window_start time, window_end time
)
language plpgsql stable security invoker set search_path = ''
as $$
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
    where e.id_property=p_property and upper(coalesce(e.estatus,''))<>'INACTIVO'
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
      root.id root_id,root.code,e.id asset_id,e.id_equipamento type_id,e.created_at
    from public.checklist_schedules s
    join public.properties b on b.id=s.property_id and b.is_active
    join active_assets e on e.id_equipamento=s.equipamento_id
    left join public.checklist_overrides_on(p_day) o on o.schedule_id=s.id and o.equipo_id=e.id
    join active_assets root on root.id=coalesce(e.checklist_parent_id,e.id)
    join public.equipamentos target on target.id=e.id_equipamento
    join public.equipamentos t on t.id=root.id_equipamento
    join public.sistemas sys on sys.id=t.id_sistema and sys.activo is not false
    left join inventory i on i.asset_id=root.id
    where s.property_id=p_property and s.is_active
      and s.start_date<=p_day and (s.end_date is null or s.end_date>=p_day)
      and not exists (select from active_assets child where child.checklist_parent_id=e.id)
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
    left join public.checklist_workday_exceptions ex on ex.exception_date=d.day
    left join public.checklist_workday_config cfg on cfg.id='00000000-0000-0000-0000-000000000001'
    where d.day>=s.start_date and (s.end_date is null or d.day<=s.end_date)
      and ex.is_working_day is not false
      and case when s.work_days is not null then extract(isodow from d.day)::int=any(s.work_days)
        else coalesce(ex.is_working_day,extract(isodow from d.day)::int=any(coalesce(cfg.work_days,array[1,2,3,4,5]))) end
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
    select p.id,r.equipo_id,p.period_start,r.id response_id,
      r.submitted_at at time zone 'America/Lima' submitted,
      row_number() over(partition by p.id,r.equipo_id,p.period_start order by r.submitted_at,r.id) seq,
      (r.submitted_at at time zone p.tz)::date=any(p.workdays)
        and (r.submitted_at at time zone p.tz)::time between p.window_start and p.window_end timely
    from public.checklist_response r
    join targets t on t.asset_id=r.equipo_id and t.type_id=r.equipamento_id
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
$$;

create or replace function public.operation_close(d date) returns void
language plpgsql security definer set search_path='' as $$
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
      and c.id_equipamento is not null and upper(coalesce(c.estatus,''))<>'INACTIVO'
      and (c.created_at is null or c.created_at<cutoff)
    where root.created_at is null or root.created_at<cutoff
  ), scheduled as (
    select t.*,s.id schedule,coalesce(o.frequency,s.frequency) frequency,
      greatest(s.start_date,o.frequency_anchor) effective_start,
      public.operation_period(d,greatest(s.start_date,o.frequency_anchor),coalesce(o.frequency,s.frequency)) period
    from targets t left join public.checklist_schedules s on s.property_id=t.property_id
      and s.equipamento_id=t.leaf_type and s.is_active
      and s.start_date<=d and (s.end_date is null or s.end_date>=d)
    left join public.checklist_overrides_on(d) o on o.schedule_id=s.id and o.equipo_id=t.leaf
  ), frozen as (
    select a.property_id,jsonb_object_agg(a.leaf::text,jsonb_build_object(
      'root',a.asset_id,'code',a.codigo,'leafCode',a.leaf_code,'type',a.leaf_type,
      'family',a.family,'system',a.system_name,'group',a.group_name,'weight',a.weight,
      'schedule',a.schedule,'frequency',a.frequency,'period',a.period,'reading',r.reading)) leaves
    from scheduled a left join lateral (
      select public.operation_reading(cr) reading from public.checklist_response cr
      where cr.equipo_id=a.leaf and cr.equipamento_id=a.leaf_type and case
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
end $$;


notify pgrst, 'reload schema';
