-- Local Supabase copy only. All fixtures and closures are rolled back.
-- Get-Content -Raw scripts/qa/checklist-schedule-overrides.sql | docker exec -i supabase_db_gemadec23 psql -U postgres -X -v ON_ERROR_STOP=1
\set ON_ERROR_STOP on
begin;
set local lock_timeout='6s';
set local statement_timeout='180s';
set local plpgsql.check_asserts=on;
set local time zone 'Pacific/Auckland';

do $fixture$
declare
  p uuid:='6b9a771f-1280-4f05-9d1f-91edf33fddd5';
  d date;
  kind uuid;
  assets uuid[];
  s uuid;
  a uuid;
  t uuid;
  outside_id uuid;
begin
  select id into strict a from public.users where is_active and role='SUPERADMIN' order by id limit 1;
  select id into strict t from public.users where is_active and role='TECNICO'
    and public.can_read_property(p,id) order by id limit 1;
  select id into strict outside_id from public.users where is_active and role='TECNICO'
    and not public.can_read_property(p,id) order by id limit 1;
  select candidate into strict d from (
    select least((select min(work_day) from public.compliance_calendar),
      (select min(work_day) from public.operation_calendar))-n candidate
    from generate_series(5,30) n
  ) choices where not exists(select from public.checklist_workday_exceptions
    where exception_date between candidate and candidate+2)
  order by candidate desc limit 1;

  select e.id_equipamento,array_agg(e.id order by e.id) into strict kind,assets
  from public.equipos e join public.equipamentos et on et.id=e.id_equipamento
  join public.sistemas sys on sys.id=et.id_sistema and sys.activo
  where e.id_property=p and upper(coalesce(e.estatus,''))<>'INACTIVO'
    and e.created_at<(d-1)::timestamp at time zone 'America/Lima'
    and e.checklist_parent_id is null
    and not exists (select from public.equipos c where c.checklist_parent_id=e.id)
    and not exists (select from public.checklist_response r where r.equipo_id=e.id)
    and not exists (select from public.checklist_schedules cs
      where cs.property_id=p and cs.equipamento_id=e.id_equipamento)
  group by e.id_equipamento having count(*) between 2 and 6 order by count(*),1 limit 1;

  insert into public.checklist_schedules(property_id,equipamento_id,frequency,execution_range_days,
    start_date,window_start,window_end,work_days)
  values(p,kind,'DIARIA',1,d-1,'07:00','21:00',array[1,2,3,4,5,6,7]) returning id into s;
  -- One asset weekly, with a partial restoration the following day.
  insert into public.checklist_schedule_overrides(schedule_id,equipo_id,frequency,frequency_anchor,
    effective_from,window_start,window_end,work_days,updated_by,updated_at)
  values(s,assets[1],'SEMANAL',d,d,'08:00','17:00',array[1,2,3,4,5,6,7],a,
      d::timestamp at time zone 'America/Lima'),
    (s,assets[1],'SEMANAL',d,d+1,null,null,null,a,
      (d+1)::timestamp at time zone 'America/Lima');
  perform set_config('qa.asset',assets[1]::text,true);
  perform set_config('qa.other',assets[2]::text,true);
  perform set_config('qa.schedule',s::text,true);
  perform set_config('qa.property',p::text,true);
  perform set_config('qa.day',d::text,true);
  perform set_config('qa.admin',a::text,true);
  perform set_config('qa.tech',t::text,true);
  perform set_config('qa.outside',outside_id::text,true);
  perform set_config('request.jwt.claim.sub',a::text,true);
  perform set_config('qa.revision',(select revision::text from public.gema_sync_revisions where domain='catalog'),true);
  perform set_config('qa.history',(select count(*)::text from public.compliance_closures),true);
end $fixture$;

set local role authenticated;
do $api$
declare
  p uuid:=current_setting('qa.property')::uuid;
  s uuid:=current_setting('qa.schedule')::uuid;
  asset uuid:=current_setting('qa.asset')::uuid;
  other_asset uuid:=current_setting('qa.other')::uuid;
  d date:=current_setting('qa.day')::date;
  first_id uuid;
  second_id uuid;
  old_time timestamptz;
  rule record;
  v record;
begin
  select * into strict rule from public.current_checklist_schedule_overrides
    where schedule_id=s and equipo_id=asset;
  assert rule.frequency_anchor=d and rule.window_start is null;
  old_time:=clock_timestamp();
  first_id:=public.save_checklist_schedule_override(s,asset,'SEMANAL','06:00','18:00',
    array[7,3,7]::smallint[],rule.id);
  select * into strict rule from public.current_checklist_schedule_overrides where id=first_id;
  assert rule.frequency_anchor=d and rule.work_days=array[3,7]::smallint[];
  assert (select revision::text from public.gema_sync_revisions where domain='catalog')<>current_setting('qa.revision');
  assert first_id=public.save_checklist_schedule_override(s,asset,'SEMANAL','06:00','18:00',
    array[3,7]::smallint[],first_id);
  begin
    perform public.save_checklist_schedule_override(s,asset,p_expected_id=>null);
    assert false,'stale edit';
  exception when serialization_failure then null; end;
  begin
    perform public.save_checklist_schedule_override(s,asset,p_window_start=>'09:00');
    assert false,'unpaired time';
  exception when check_violation then null; end;
  begin
    perform public.save_checklist_schedule_override(s,asset,p_work_days=>array[8]::smallint[]);
    assert false,'invalid weekday';
  exception when check_violation then null; end;
  begin
    perform public.save_checklist_schedule_override(s,gen_random_uuid(),'QUINCENAL');
    assert false,'asset not in scope';
  exception when invalid_parameter_value then null; end;

  second_id:=public.save_checklist_schedule_override(s,asset,'QUINCENAL',p_expected_id=>first_id);
  select * into strict rule from public.current_checklist_schedule_overrides where id=second_id;
  assert rule.frequency_anchor=(clock_timestamp() at time zone 'America/Lima')::date;
  select * into strict v from public.validate_checklist_schedule(asset,old_time);
  assert v.frequency='SEMANAL' and v.window_start='07:00','pre-edit offline response';
  select * into strict v from public.validate_checklist_schedule(asset,clock_timestamp());
  assert v.frequency='QUINCENAL' and v.window_start='07:00';
  perform public.save_checklist_schedule_override(s,asset,p_expected_id=>second_id);
  assert not exists(select from public.current_checklist_schedule_overrides where schedule_id=s and equipo_id=asset);
  assert (select count(*) from public.checklist_schedule_overrides where schedule_id=s and equipo_id=asset)=5;
  select * into strict v from public.validate_checklist_schedule(asset,clock_timestamp());
  assert v.frequency='DIARIA';
  select * into strict v from public.validate_checklist_schedule(asset,(d+time '07:15') at time zone 'America/Lima');
  assert not v.allowed and v.frequency='SEMANAL';
  select * into strict v from public.validate_checklist_schedule(other_asset,(d+time '07:15') at time zone 'America/Lima');
  assert v.allowed and v.frequency='DIARIA';
  select * into strict v from public.validate_checklist_schedule(asset,((d+1)+time '07:15') at time zone 'America/Lima');
  assert v.allowed and v.frequency='SEMANAL' and v.period_start=d and v.period_end=d+6;

  perform set_config('request.jwt.claim.sub',current_setting('qa.outside'),true);
  assert not exists(select from public.checklist_schedule_overrides where schedule_id=s);
  perform set_config('request.jwt.claim.sub',current_setting('qa.tech'),true);
  assert exists(select from public.checklist_schedule_overrides where schedule_id=s);
  begin
    perform public.save_checklist_schedule_override(s,asset,'MENSUAL');
    assert false,'technician write';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.checklist_schedule_overrides where schedule_id=s;
    assert false,'history deletion';
  exception when insufficient_privilege then null; end;
end $api$;
reset role;

do $freeze$
declare
  p uuid:=current_setting('qa.property')::uuid;
  s uuid:=current_setting('qa.schedule')::uuid;
  asset uuid:=current_setting('qa.asset')::uuid;
  other_asset uuid:=current_setting('qa.other')::uuid;
  d date:=current_setting('qa.day')::date;
  v record;
begin
  assert (select count(*) from public.compliance_closures)=current_setting('qa.history')::int;
  select * into strict v from public.compliance_live_slots(p,d,null) where asset_id=asset;
  assert v.frequency='SEMANAL' and v.period_start=d and v.schedule_id=s
    and v.window_start='08:00' and v.window_end='17:00' and v.deadline=d+6+time '17:00'
    and cardinality(v.workdays)=7;
  select * into strict v from public.compliance_live_slots(p,d,null) where asset_id=other_asset;
  assert v.frequency='DIARIA' and v.period_start=d and v.deadline=d+time '21:00';
  perform public.compliance_close(d);
  perform public.operation_close(d);
  assert exists(select from public.compliance_slots where asset_id=asset and work_day=d
    and frequency='SEMANAL' and status='pending' and schedule_id=s);
  assert exists(select from public.operation_closures where property_id=p and work_day=d
    and leaves->(asset::text)->>'frequency'='SEMANAL'
    and leaves->(other_asset::text)->>'frequency'='DIARIA');
end $freeze$;

set local role authenticated;
do $offline$
declare
  s uuid:=current_setting('qa.schedule')::uuid;
  asset uuid:=current_setting('qa.asset')::uuid;
  d date:=current_setting('qa.day')::date;
  instant timestamptz:=(d+time '09:00') at time zone 'America/Lima';
  new_id uuid:=gen_random_uuid();
  v record;
begin
  begin
    insert into public.checklist_response(user_created,equipo_id,equipo_codigo,equipamento_id,
      equipamento_nombre,frequency,period_start,period_end,respuestas_json,form_started_at,submitted_at,
      checklist_schedule_id)
    select auth.uid(),e.id,e.codigo,e.id_equipamento,'QA','DIARIA',d,d,'{}',instant,instant,s
      from public.equipos e where e.id=asset;
    assert false,'base frequency bypassed an exception';
  exception when check_violation then null; end;
  insert into public.checklist_response(id,user_created,equipo_id,equipo_codigo,equipamento_id,
    equipamento_nombre,frequency,period_start,period_end,respuestas_json,form_started_at,submitted_at,
    checklist_schedule_id)
  select new_id,auth.uid(),e.id,e.codigo,e.id_equipamento,'QA','SEMANAL',d,d+6,
    '{"resumen":{"estado_operatividad":"stand_by"}}'::jsonb,instant,instant,s
  from public.equipos e where e.id=asset;
  assert found;
  perform set_config('qa.receipt',new_id::text,true);
  select * into strict v from public.validate_checklist_schedule(asset,instant);
  assert v.current_count=1 and not v.allowed;
end $offline$;
reset role;

do $reconcile$
declare
  p uuid:=current_setting('qa.property')::uuid;
  asset uuid:=current_setting('qa.asset')::uuid;
  d date:=current_setting('qa.day')::date;
  r public.checklist_response%rowtype;
  report jsonb;
begin
  select * into strict r from public.checklist_response where id=current_setting('qa.receipt')::uuid;
  assert r.created_at>r.submitted_at;
  perform public.compliance_reconcile(r);
  perform public.operation_reconcile(r);
  assert exists(select from public.compliance_slots where asset_id=asset and work_day=d and revision=1
    and response_id is null and status='pending');
  assert exists(select from public.compliance_slots where asset_id=asset and work_day=d and revision=2
    and response_id=r.id and status='on_time');
  assert exists(select from public.operation_closures where property_id=p and work_day=d and revision=2
    and leaves->(asset::text)->'reading'->>'id'=r.id::text);
  perform set_config('request.jwt.claim.sub',current_setting('qa.admin'),true);
  report:=public.get_checklist_compliance(d,d,p,p_frequency=>'SEMANAL');
  assert (report->>'count')::int=1 and report->'items'->0->>'status'='on_time';
  assert jsonb_array_length(public.get_operation_timeline(p,d,d))=2;
  raise notice 'OK: overrides, RLS, sync revision, offline validation and both closure corrections';
end $reconcile$;
rollback;
