-- Local Supabase clone only. PowerShell:
-- Get-Content -Raw scripts/qa/checklist-closures.sql | docker exec -i supabase_db_gemadec23 psql -U postgres -v ON_ERROR_STOP=1
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';
set local statement_timeout = '90s';
set local plpgsql.check_asserts = on;
-- The session date must not decide whether a submission belongs to a Lima closure.
set local time zone 'Pacific/Auckland';

do $qa$
declare
  admin_id uuid;
  p uuid;
  kind uuid;
  schedule_id uuid;
  assets uuid[];
  n integer;
  d date;
  day_index integer;
  test_hour time;
  report jsonb;
  summary jsonb;
  baseline jsonb;
  first_upload uuid := gen_random_uuid();
  second_upload uuid := gen_random_uuid();
  state record;
begin
  select id into strict admin_id from public.users
    where is_active and role='SUPERADMIN' order by id limit 1;
  perform set_config('request.jwt.claim.sub',admin_id::text,true);

  -- Use four unused days just before the existing calendar, including weekends.
  select first_day-offset_days into strict d
  from (
    select coalesce(min(work_day),public.operation_work_day(statement_timestamp())+1) first_day
    from public.compliance_calendar
  ) c cross join generate_series(3,60) offset_days
  where not exists (
    select from public.checklist_workday_exceptions
    where not is_working_day and exception_date between first_day-offset_days-1 and first_day-offset_days+2
  ) order by offset_days limit 1;

  -- Reuse unassigned assets in the clone. No inventory edits or fixed codes/IDs.
  select e.id_property,e.id_equipamento,array_agg(e.id order by e.id)
    into strict p,kind,assets
  from public.equipos e
  join public.properties b on b.id=e.id_property and b.is_active
  join public.equipamentos t on t.id=e.id_equipamento
  join public.sistemas sys on sys.id=t.id_sistema and sys.activo
  where upper(coalesce(e.estatus,''))<>'INACTIVO'
    and not exists (select from public.checklist_schedules s where s.property_id=e.id_property)
  group by e.id_property,e.id_equipamento
  having count(*) between 3 and 20
    and bool_and(e.checklist_parent_id is null and e.codigo is not null
      and e.created_at < (d-1)::timestamp at time zone 'America/Lima')
    and bool_and(not exists (select from public.equipos child where child.checklist_parent_id=e.id))
    and bool_and(not exists (select from public.checklist_response r where r.equipo_id=e.id))
  order by count(*),e.id_property,e.id_equipamento limit 1;
  n := cardinality(assets);
  insert into public.checklist_schedules(property_id,equipamento_id,frequency,start_date,
    end_date,execution_range_days,window_start,window_end,work_days,created_at)
  values(p,kind,'SEMANAL',d,d+2,3,'08:00','20:00',array[1,2,3,4,5,6,7],d-1)
  returning id into schedule_id;

  perform pg_advisory_xact_lock(122016,2);
  for day_index in 0..2 loop
    perform public.compliance_close(d+day_index);
    perform public.compliance_close(d+day_index);
  end loop;
  assert (select count(*)=3 and max(revision)=1 from public.compliance_closures
    where property_id=p and work_day between d and d+2), 'Originals must be unique';
  set local role authenticated;
  assert (select count(*)=3 from jsonb_to_recordset(public.get_property_checklist_closure_dates(p)) as picker(day date)
    where day between d and d+2), 'Missing dates in summary picker';
  select jsonb_agg(h order by day) into baseline
    from public.get_property_checklist_history(p,d,d+2) h;
  assert jsonb_array_length(baseline)=3 and (baseline#>>'{0,pending}')::int=n
    and (baseline#>>'{2,overdue}')::int=n, 'Open and expired deadlines';
  report := public.get_property_checklist_report(p,d,d+2);
  summary := public.get_property_checklist_overview(p,d+1,d+1);
  assert (report->>'count')::int=n, 'One weekly slot per asset over a range';
  assert (summary#>>'{groups,0,pending}')::int=n, 'Pending asset detail';
  reset role;

  update public.checklist_schedules set is_active=false,frequency='DIARIA',
    execution_range_days=1,window_end='09:00' where id=schedule_id;
  set local role authenticated;
  assert public.get_property_checklist_report(p,d,d+2)=report, 'Range changed with live schedule';
  assert public.get_property_checklist_overview(p,d+1,d+1)=summary, 'Summary changed with live schedule';
  assert (select jsonb_agg(h order by day)=baseline
    from public.get_property_checklist_history(p,d,d+2) h), 'History changed with live schedule';
  reset role;

  -- Model accepted responses from one author, in two uploads. Exactly midnight
  -- belongs to the next day and is outside the original 08:00-20:00 window.
  insert into public.checklist_response(user_created,equipamento_id,equipamento_nombre,
    equipo_id,equipo_codigo,frequency,period_start,period_end,respuestas_json,
    form_started_at,submitted_at,checklist_schedule_id)
  select admin_id,kind,'QA',e.id,e.codigo,'SEMANAL',d,d+2,
    jsonb_build_object('sync_batch_id',v.upload),ts.submitted-interval '1 minute',
    ts.submitted,schedule_id
  from (values
    (assets[1],d+1+time '19:59:59',first_upload),
    (assets[2],d+2+time '00:00',first_upload),
    (assets[3],d+2+time '19:59:59',second_upload)
  ) v(asset,local_time,upload)
  join public.equipos e on e.id=v.asset
  cross join lateral (select v.local_time at time zone 'America/Lima' submitted) ts;
  perform public.run_compliance_close();
  assert (select max(revision)=4 from public.compliance_closures
    where property_id=p and work_day=d+2), 'First worker run missed a queued response';

  -- Client retries with the original submission IDs and repeat worker ticks.
  for day_index in 1..2 loop
    insert into public.checklist_response(user_created,equipamento_id,equipamento_nombre,
      equipo_id,equipo_codigo,frequency,period_start,period_end,respuestas_json,
      form_started_at,submitted_at,checklist_schedule_id,client_submission_id)
    select user_created,equipamento_id,equipamento_nombre,equipo_id,equipo_codigo,
      frequency,period_start,period_end,respuestas_json,form_started_at,submitted_at,
      checklist_schedule_id,client_submission_id
    from public.checklist_response where equipo_id=any(assets) and period_start=d
    on conflict(client_submission_id) do nothing;
    -- Also replay a worker batch explicitly, independently of the client constraint.
    insert into public.compliance_queue(response_id,received_at)
      select id,created_at from public.checklist_response
      where equipo_id=any(assets) and period_start=d on conflict do nothing;
    perform public.run_compliance_close();
  end loop;

  set local role authenticated;
  select * into strict state from public.get_property_checklist_history(p,d,d);
  assert state.revision=1 and state.pending=n and not state.has_activity, 'Changed an earlier day';
  select * into strict state from public.get_property_checklist_history(p,d+1,d+1);
  assert state.revision=2 and state.on_time=1 and state.pending=n-1 and state.has_activity,
    'Replay must use the original time window and Lima day';
  select * into strict state from public.get_property_checklist_history(p,d+2,d+2);
  assert state.revision=4 and state.recalculations=2
    and state.on_time=2 and state.late=1 and state.overdue=n-3,
    'Missing revisions, duplicates or incorrect final counts';
  assert (select count(*)=1 from jsonb_to_recordset(public.get_property_checklist_revisions(p,d+2))
      as changes(revision int,correction jsonb,overdue int)
    where revision=1 and correction is null and overdue=n), 'Lost the original closure';
  assert (select count(*)=3 and count(distinct c.correction->>'batch')=2
    from jsonb_to_recordset(public.get_property_checklist_revisions(p,d+2)) c(correction jsonb)
    join public.checklist_response r on r.id=(c.correction->>'response')::uuid
    where c.correction->>'reason'='late_sync' and (c.correction->>'root_id')::uuid=r.equipo_id
      and c.correction->>'code'=r.equipo_codigo and (c.correction->>'technician')::uuid=admin_id
      and (c.correction->>'submitted')::timestamptz=r.submitted_at
      and (c.correction->>'received')::timestamptz=r.created_at
      and c.correction->>'batch'=r.respuestas_json->>'sync_batch_id'),
    'Incorrect revision metadata';
  report := public.get_property_checklist_report(p,d,d+2);
  assert (report->>'count')::int=n and (report#>>'{groups,0,on_time}')::int=2
    and (report#>>'{groups,0,late}')::int=1, 'Range disagrees with final closure';
  summary := public.get_property_checklist_overview(p,d+1,d+1);
  assert (summary#>>'{groups,0,on_time}')::int=1
    and jsonb_array_length(summary#>'{groups,0,pending_assets}')=n-1,
    'Updated overview and pending list disagree';
  reset role;

  -- Two daily occurrences. A late upload of an earlier reading shifts the
  -- previous one to slot 2. Further readings after the first two are ignored.
  update public.checklist_schedules set is_active=true,occurrences_per_day=2,
    start_date=d-1,end_date=d-1,window_end='20:00' where id=schedule_id;
  perform public.compliance_close(d-1);
  foreach test_hour in array array[time '21:00',time '15:00',time '09:00',time '22:00'] loop
    insert into public.checklist_response(user_created,equipamento_id,equipamento_nombre,
      equipo_id,equipo_codigo,frequency,period_start,period_end,respuestas_json,
      form_started_at,submitted_at,checklist_schedule_id)
    select admin_id,kind,'QA',e.id,e.codigo,'DIARIA',d-1,d-1,'{}'::jsonb,
      ts.submitted-interval '1 minute',ts.submitted,schedule_id
    from public.equipos e
    cross join lateral (select (d-1+test_hour) at time zone 'America/Lima' submitted) ts
    where e.id=assets[1];
    perform public.run_compliance_close();
  end loop;

  set local role authenticated;
  select * into strict state from public.get_property_checklist_history(p,d-1,d-1);
  assert state.revision=4 and state.recalculations=1 and state.on_time=2
    and state.overdue=2*n-2 and state.late=0, 'Extra responses or displaced slots counted';
  assert (select array_agg(submitted::time order by seq)=array[time '09:00',time '15:00']
    from public.property_checklist_slots(p,d-1,d-1) where asset_id=assets[1]),
    'Occurrences ordered by receipt, not submission';
  assert (select count(*)=1
    from jsonb_to_recordset(public.get_property_checklist_revisions(p,d-1))
      as changes(revision int,on_time int,late int,overdue int)
    where revision=3 and on_time=1 and late=1 and overdue=2*n-2),
    'Earlier revision lost after the second slot was replaced';

  assert not has_function_privilege('authenticated','public.run_compliance_close()','execute')
    and not has_function_privilege('authenticated','public.compliance_close(date)','execute')
    and not has_table_privilege('authenticated','public.compliance_closures','select')
    and not has_table_privilege('authenticated','public.compliance_slots','select'),
    'Internal closure data or worker accessible to end users';
  perform set_config('request.jwt.claim.sub','',true);
  begin
    perform public.get_property_checklist_history(p,d,d+2);
    raise exception 'History exposed without a superadministrator';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.get_property_checklist_revisions(p,d+2);
    raise exception 'Revision audit exposed without a superadministrator';
  exception when insufficient_privilege then null;
  end;
  reset role;
  raise notice 'OK: originals, frozen windows, dates, late uploads, retries, details, occurrence order, permissions';
end;
$qa$;

set constraints all immediate;
rollback;
