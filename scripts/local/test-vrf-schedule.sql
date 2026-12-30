-- Exclusivo para la copia local de Torre Stark con los sistemas iniciales y ejemplos adicionales.
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts=on;
do $$declare actor uuid;sid uuid;begin
 select u.id,s.id into strict actor,sid from public.users u join auth.sessions s on s.user_id=u.id
 where u.is_active and u.role='SUPERADMIN' and public.gema_web_session_is_active(u.id,s.id::text) limit 1;
 perform set_config('request.jwt.claims',json_build_object('sub',actor,'session_id',sid,'role','authenticated')::text,true);
 assert not has_function_privilege('anon','public.gema_vrf(uuid,jsonb)','execute');
end $$;
set local role authenticated;
-- Copia local de Torre Stark. Los cambios se revierten al final.
do $test$
declare
  p uuid:='d42ef9f1-2db9-4c57-a623-40066dd79719';
  scope jsonb:=public.gema_vrf_schedule_scope(p);
  initial jsonb:=public.gema_vrf_checklist(p,4);
  other_rule jsonb:=public.gema_vrf_checklist(p,1)->'rule';
  schedule uuid:=(initial->>'base')::uuid;
  lead_id uuid:=(initial->>'principal')::uuid;
  old_revision uuid;
  saved uuid;
begin
  assert not has_function_privilege('anon','public.gema_vrf_schedule_scope(uuid)','execute');
  assert not has_function_privilege('anon','public.save_vrf_schedule_override(uuid,uuid,integer,uuid,text,time,time,smallint[])','execute');
  assert (select count(*)=3 from jsonb_array_elements(scope) t where t->>'lead' is not null);
  assert (select jsonb_array_length(t->'units')=20 and (t->>'lead')::uuid=lead_id from jsonb_array_elements(scope) t where t->>'num'='4');
  select id into old_revision from public.checklist_schedule_overrides where schedule_id=schedule and equipo_id=lead_id order by effective_from desc,updated_at desc limit 1;
  begin
    perform public.save_vrf_schedule_override(schedule,lead_id,2,old_revision,'SEMANAL',null,null,null);
    assert false,'Otro sistema';
  exception when serialization_failure then null; end;
  begin
    perform public.save_vrf_schedule_override(schedule,(initial#>>'{members,1,id}')::uuid,4,old_revision,'DIARIA',null,null,null);
    assert false,'Un evaporador no es un destino';
  exception when serialization_failure then null; end;
  saved:=public.save_vrf_schedule_override(schedule,lead_id,4,old_revision,'SEMANAL','07:30','18:30',array[1,2,3,4,5]::smallint[]);
  perform set_config('qa.original',initial::text,true);
  perform set_config('qa.saved',saved::text,true);
  perform set_config('qa.other_rule',other_rule::text,true);
  perform set_config('qa.old_revision',coalesce(old_revision::text,''),true);
end $test$;
-- Cada lectura simula una nueva solicitud, posterior a la revisión guardada.
do $test$
declare
  p uuid:='d42ef9f1-2db9-4c57-a623-40066dd79719';
  initial jsonb:=current_setting('qa.original')::jsonb;
  schedule uuid:=(initial->>'base')::uuid;
  lead_id uuid:=(initial->>'principal')::uuid;
  old_revision uuid:=nullif(current_setting('qa.old_revision'),'')::uuid;
  other_rule jsonb:=current_setting('qa.other_rule')::jsonb;
  saved uuid:=current_setting('qa.saved')::uuid;
  check_data jsonb:=public.gema_vrf_checklist(p,4);
begin
  assert (check_data->>'override')::boolean;
  assert check_data#>>'{rule,frequency}'='SEMANAL' and check_data#>>'{rule,window_start}'='07:30:00' and check_data#>>'{rule,window_end}'='18:30:00';
  assert (select work_days=array[1,2,3,4,5]::smallint[] from public.checklist_schedule_overrides where id=saved);
  assert check_data->'members'=initial->'members' and check_data->'history'=initial->'history';
  assert public.gema_vrf_checklist(p,1)->'rule'=other_rule;
  begin
    perform public.save_vrf_schedule_override(schedule,lead_id,4,old_revision,null,null,null,null);
    assert false,'Edición obsoleta';
  exception when serialization_failure then null; end;
  perform public.save_vrf_schedule_override(schedule,lead_id,4,saved,null,null,null,null);
end $test$;
do $test$
declare
  initial jsonb:=current_setting('qa.original')::jsonb;
  check_data jsonb:=public.gema_vrf_checklist('d42ef9f1-2db9-4c57-a623-40066dd79719',4);
begin
  assert not (check_data->>'override')::boolean;
  assert check_data->'rule'=initial->'rule';
  raise notice 'VRV 04: horario, días, restauración, revisión obsoleta, aislamiento e historial OK';
end $test$;

-- Traslado del principal y posterior recuperación con otro condensador.
do $test$
declare
  p uuid:='d42ef9f1-2db9-4c57-a623-40066dd79719';
  snap jsonb:=public.gema_vrf(p);
  c jsonb:=public.gema_vrf_checklist(p,4);
  lead_id uuid:=(c->>'principal')::uuid;
  spare uuid;
  target uuid:=(c->>'base')::uuid;
  original public.checklist_schedule_overrides;
begin
  select (u->>'id')::uuid into strict spare from jsonb_array_elements(snap->'units') u
    where u->>'code'='STARK-VRV-COND-005';
  begin
    perform public.save_checklist_schedule_override(target,(c#>>'{members,1,id}')::uuid,'DIARIA');
    assert false,'No debe programar un evaporador desde el editor común';
  exception when invalid_parameter_value then null; end;

  perform public.save_checklist_schedule_override(target,lead_id,'SEMANAL','06:30','19:00',array[1,3,5]::smallint[]);
  select * into strict original from public.checklist_schedule_overrides
    where schedule_id=target and equipo_id=lead_id order by updated_at desc limit 1;
  snap:=public.gema_vrf(p,jsonb_build_object('version',snap->>'version','units',
    jsonb_build_array(jsonb_build_object('id',lead_id,'sys','2'))));
  assert public.gema_vrf_checklist(p,2)->>'principal'=lead_id::text;
  c:=public.gema_vrf_checklist(p,4);
  assert c->>'principal' is null and not (c->>'override')::boolean;
  assert c#>>'{rule,allowed}'='false' and c#>>'{rule,period_start}' is null;
  assert not exists(select from (select * from public.checklist_schedule_overrides where schedule_id=target
      and equipo_id=lead_id order by updated_at desc limit 1) current_revision
    where frequency is not null or window_start is not null or work_days is not null);
  snap:=public.gema_vrf(p,jsonb_build_object('version',snap->>'version','units',
    jsonb_build_array(jsonb_build_object('id',spare,'sys','4'))));
  assert exists(select from (select * from public.checklist_schedule_overrides where schedule_id=target
      and equipo_id=spare order by updated_at desc limit 1) h
    where h.frequency=original.frequency and h.frequency_anchor=original.frequency_anchor
    and h.window_start=original.window_start and h.window_end=original.window_end and h.work_days=original.work_days);
  assert public.gema_vrf_checklist(p,4)->'history'=c->'history';
  raise notice 'VRV 04 conserva la excepción y VRV 02 hereda el horario del inmueble';
end $test$;
-- Ejemplo modular de prueba. No presupone la regla técnica de GT.
do $test$
declare
  p uuid:='d42ef9f1-2db9-4c57-a623-40066dd79719';
  c jsonb:=public.gema_vrf_checklist(p,3);
  first_id uuid:=(c->>'principal')::uuid;
  second_id uuid;
begin
  select (u->>'id')::uuid into strict second_id from jsonb_array_elements(c->'members') u
    where (u->>'out')::boolean and u->>'id'<>first_id::text;
  perform public.gema_vrf_checklist(p,3,'{"action":"schedule","frequency":"SEMANAL","start":"06:30","end":"19:00"}');
  c:=public.gema_vrf_checklist(p,3,jsonb_build_object('action','principal','id',second_id));
  assert (c->>'principal')::uuid=second_id and (c->>'override')::boolean;
  assert c#>>'{rule,frequency}'='SEMANAL';
  perform public.gema_vrf_checklist(p,3,'{"action":"inherit"}');
  c:=public.gema_vrf_checklist(p,3,jsonb_build_object('action','principal','id',first_id));
  assert not (c->>'override')::boolean;
  raise notice 'Cambio de principal con excepción y restauración OK';
end $test$;
rollback;
