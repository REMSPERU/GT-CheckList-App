-- Independent transaction from Operatividad: a failure in one job must not
-- consume the other's queue. Use the same Lima day and server receipt stamp.
create function public.compliance_close(d date) returns void
language plpgsql security definer set search_path='' as $$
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
      bool_or(extract(isodow from d)::int=any(coalesce(s.work_days,cfg.work_days))),true
    ) working_day
    from public.checklist_schedules s
    left join public.checklist_workday_config cfg on cfg.id='00000000-0000-0000-0000-000000000001'
    where s.is_active and s.property_id is not null and s.start_date<=d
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
end $$;

create function public.compliance_finish_due() returns void
language plpgsql security definer set search_path='' as $$
declare
  last_due date := public.operation_work_day(statement_timestamp());
  next_day date;
begin
  select coalesce(max(work_day)+1,last_due) into next_day from public.compliance_calendar;
  while next_day<=last_due loop
    perform public.compliance_close(next_day);
    next_day:=next_day+1;
  end loop;
end $$;

-- Re-rank a single asset's occurrences using only the frozen window and its
-- accepted readings. Keep earlier versions, including same-score corrections.
create function public.compliance_reconcile(r public.checklist_response) returns void
language plpgsql security definer set search_path='' as $$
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
    where s.asset_id=r.equipo_id and s.period_start=r.period_start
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
end $$;

create function public.compliance_enqueue() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  -- Also queue transactions started before midnight but committed afterwards.
  insert into public.compliance_queue values(new.id,new.created_at) on conflict do nothing;
  return null;
end $$;

create function public.run_compliance_close() returns void
language plpgsql security definer set search_path='' as $$
declare
  today date:=public.operation_work_day(statement_timestamp())+1;
  r public.checklist_response%rowtype;
begin
  if not pg_try_advisory_xact_lock(122016,2) then return; end if;
  perform public.compliance_finish_due();
  for r in
    with batch as (
      select response_id from public.compliance_queue order by received_at,response_id limit 500
    ), pending as (
      delete from public.compliance_queue q using batch b where b.response_id=q.response_id returning q.*
    )
    select cr.* from pending q join public.checklist_response cr on cr.id=q.response_id
    where cr.submitted_at<today::timestamp at time zone 'America/Lima'
    order by q.received_at,q.response_id
  loop
    perform public.compliance_reconcile(r);
  end loop;
end $$;

create function public.compliance_before_change() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform public.compliance_finish_due();
  return null;
end $$;

revoke all on function public.compliance_close(date),public.compliance_finish_due(),
  public.compliance_reconcile(public.checklist_response),public.compliance_enqueue(),
  public.run_compliance_close(),public.compliance_before_change() from public,anon,authenticated;

create trigger compliance_enqueue after insert on public.checklist_response
  for each row when (new.extraordinary_assignment_id is null)
  execute function public.compliance_enqueue();

-- Close missing days before a configuration edit, even if cron was offline.
do $triggers$
declare source text;
begin
  foreach source in array array['checklist_schedules','checklist_weights','equipos',
    'equipamentos','sistemas','properties','checklist_workday_exceptions','checklist_workday_config']
  loop
    execute format('create trigger compliance_before_change before insert or update or delete
      on public.%I for each statement execute function public.compliance_before_change()',source);
  end loop;
end $triggers$;

-- Bootstrap the available December history once. Use the schedule available
-- at installation, then replay historical receipts in their actual order.
do $init$
declare
  start_day date := date '2026-12-01';
  last_due date := public.operation_work_day(statement_timestamp());
  d date := least(start_day,last_due);
  r public.checklist_response%rowtype;
begin
  while d<=last_due loop
    perform public.compliance_close(d);
    d:=d+1;
  end loop;
  for r in
    select cr.* from public.checklist_response cr
    where cr.extraordinary_assignment_id is null
      and cr.created_at >= (start_day+1)::timestamp at time zone 'America/Lima'
      and cr.submitted_at < (last_due+1)::timestamp at time zone 'America/Lima'
      and cr.submitted_at < (cr.created_at at time zone 'America/Lima')::date::timestamp at time zone 'America/Lima'
    order by cr.created_at,cr.id
  loop
    perform public.compliance_reconcile(r);
  end loop;
end $init$;

select cron.schedule('gema-compliance-daily','* * * * *','select public.run_compliance_close()');
notify pgrst, 'reload schema';
