-- Prueba transaccional para la copia local de diciembre. No conserva sesiones ni motivos.
begin;
create temporary table test_close(property_id uuid,work_day date,revision int) on commit drop;
create trigger test_capture after insert on test_close for each row
  execute function gema_internal.freeze_daily_team();
do $$
declare actor uuid; site uuid; other_site uuid; d date; sid uuid:=gen_random_uuid();
  admin_id uuid; admin_session uuid:=gen_random_uuid(); receipt timestamptz; data jsonb;
  valid_actor uuid; valid_day date; valid_site uuid;
begin
  select a.technician,a.property_id,b.property_id,a.work_day into strict actor,site,other_site,d
  from gema_internal.daily_tracking a join gema_internal.daily_tracking b
  on a.technician=b.technician and a.work_day=b.work_day and a.property_id<>b.property_id
  where a.work_day='2026-12-16' and a.reason is null and b.reason is null limit 1;
  -- El disparador captura al técnico inicial una sola vez y omite revisiones.
  delete from gema_internal.daily_tracking where technician=actor and property_id=site and work_day=d;
  insert into test_close values(site,d,2);
  assert not exists(select from gema_internal.daily_tracking where technician=actor and property_id=site and work_day=d);
  insert into test_close values(site,d,1),(site,d,1);
  assert (select count(*) from gema_internal.daily_tracking where technician=actor and property_id=site and work_day=d)=1;
  select u.id into strict admin_id from public.users u join auth.users au on au.id=u.id
    where u.role='SUPERADMIN' and u.is_active limit 1;
  insert into auth.sessions(id,user_id) values(sid,actor),(admin_session,admin_id);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'session_id',sid)::text,true);
  assert not has_table_privilege('authenticated','gema_internal.daily_tracking','select');
  assert not has_table_privilege('authenticated','gema_internal.daily_tracking','update');
  assert not has_function_privilege('anon','public.submit_daily_justification(uuid,date,text)','execute');
  begin perform public.checklist_tracking(d); raise exception 'Acceso a otros técnicos';
    exception when insufficient_privilege then null;end;
  assert (select count(*) from public.my_daily_justifications() j where j.work_day=d and j.property_id in(site,other_site))=2;
  begin perform public.submit_daily_justification(site,d,'   '); raise exception 'Vacía';
    exception when invalid_parameter_value then null;end;
  begin perform public.submit_daily_justification(site,d,repeat('x',2001)); raise exception 'Larga';
    exception when invalid_parameter_value then null;end;
  begin perform public.submit_daily_justification(site,current_date+1,'QA'); raise exception 'Futura';
    exception when invalid_parameter_value then null;end;
  begin perform public.submit_daily_justification(gen_random_uuid(),d,'QA'); raise exception 'Ajena';
    exception when insufficient_privilege then null;end;
  receipt:=public.submit_daily_justification(site,d,' QA ');
  assert receipt is not null and receipt=public.submit_daily_justification(site,d,'QA');
  begin perform public.submit_daily_justification(site,d,'Otro'); raise exception 'Sobrescritura';
    exception when raise_exception then assert sqlerrm='La justificación ya fue registrada.';end;
  assert exists(select from public.my_daily_justifications() j where j.work_day=d and j.property_id=other_site);
  assert not exists(select from public.my_daily_justifications() j where j.work_day=d and j.property_id=site);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'session_id',admin_session)::text,true);
  begin perform public.submit_daily_justification(site,d,'QA'); raise exception 'Suplantación';
    exception when insufficient_privilege then null;end;
  data:=public.checklist_tracking(d);
  assert (select count(*) from jsonb_array_elements(data->'team') t where t->'reason'->>'message'='QA'
    and (t->>'tech')::uuid=actor and (t->>'id')::uuid=site and (t->>'d')::date=d)=1;
  -- Un diario real recibido tarde, representado por una justificación anterior en la transacción.
  select t.technician,t.property_id,t.work_day into strict valid_actor,valid_site,valid_day
  from gema_internal.daily_tracking t join gema_internal.daily_work('2026-12-01','2026-12-29') w
  on w.id=t.property_id and w.tech=t.technician and w.d=t.work_day and w.n>0
  where t.reason is null limit 1;
  sid:=gen_random_uuid();
  insert into auth.sessions(id,user_id) values(sid,valid_actor);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',valid_actor,'session_id',sid)::text,true);
  begin perform public.submit_daily_justification(valid_site,valid_day,'QA');raise exception 'Ya realizó';
    exception when raise_exception then assert sqlerrm='Ya hay diarios registrados.';end;
  update gema_internal.daily_tracking set reason='Anterior',sent_at=statement_timestamp()
  where property_id=valid_site and work_day=valid_day and technician=valid_actor;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'session_id',admin_session)::text,true);
  data:=public.checklist_tracking(valid_day);
  assert exists(select from jsonb_array_elements(data->'team') t where t->'reason'->>'message'='Anterior' and (t->>'n')::int>0);
  assert not exists(select from gema_internal.daily_tracking t where not exists (
    select from public.compliance_slots s where s.property_id=t.property_id and s.work_day=t.work_day
    and s.frequency='DIARIA' and s.revision=1));
  -- Las 23:59 de Lima todavía pertenecen al día laborable, aunque sea mañana en UTC.
  delete from gema_internal.daily_tracking where property_id=site and work_day=d and technician=actor;
  update public.user_properties set assigned_at=d+1+time '05:00' where property_id=site and user_id=actor;
  perform gema_internal.capture_daily_team(site,d);
  assert not exists(select from gema_internal.daily_tracking where property_id=site and work_day=d and technician=actor);
  update public.user_properties set assigned_at=d+1+time '04:59' where property_id=site and user_id=actor;
  perform gema_internal.capture_daily_team(site,d);
  assert exists(select from gema_internal.daily_tracking where property_id=site and work_day=d and technician=actor);
  raise notice 'OK seguimiento y límite del día en Lima';
end $$;
rollback;
