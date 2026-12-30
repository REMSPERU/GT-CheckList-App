-- Solo copia local con las programaciones de diciembre de 2026.
begin;
set local plpgsql.check_asserts = on;
create temp table cases as
select s.id schedule, s.property_id site, s.equipamento_id kind, a.id asset, a.codigo code,
  s.start_date + ((date '2026-12-30'-s.start_date)/15)*15 mobile,
  (select id from public.users where role='TECNICO' and is_active limit 1) tech
from public.checklist_schedules s
cross join lateral (
  select e.id,e.codigo from public.equipos e
  where e.id_property=s.property_id and e.id_equipamento=s.equipamento_id
    and public.gema_asset_available(e.id,'2026-12-30 15:00Z')
    and not exists(select from public.checklist_response r where r.equipo_id=e.id
      and r.submitted_at>='2026-12-16 05:00Z' and frequency='QUINCENAL')
  order by e.codigo limit 1
) a where s.frequency='QUINCENAL' and s.is_active;
insert into public.user_properties(property_id,user_id,assigned_by)
 select site,tech,tech from cases c where not exists(
   select from public.user_properties where property_id=c.site and user_id=c.tech);
grant select on cases to authenticated;
set local role authenticated;
do $test$
declare
 c cases; r public.checklist_response; saved public.checklist_response; n int:=0;
begin
 for c in select * from cases loop
  perform set_config('request.jwt.claims',json_build_object('sub',c.tech,'role','authenticated')::text,true);
  assert public.get_user_role()='TECNICO';
  r.id:=gen_random_uuid(); r.client_submission_id:=gen_random_uuid(); r.user_created:=c.tech;
  r.equipo_id:=c.asset; r.equipo_codigo:=c.code; r.equipamento_id:=c.kind;
  r.equipamento_nombre:='Fan coils'; r.checklist_schedule_id:=c.schedule;
  r.respuestas_json:='{}'; r.frequency:='QUINCENAL';
  r.submitted_at:='2026-12-30 15:00Z'; r.form_started_at:=r.submitted_at-interval '1 minute';
  r.created_at:=now(); r.updated_at:=now();
  r.evidencia_general_fotos:='[]'; r.duration_seconds:=60; r.interaction_count:=1;
  r.total_questions:=0; r.total_ok:=0; r.total_observed:=0; r.total_photos:=0;
  r.period_start:=c.mobile; r.period_end:=c.mobile+13;
  begin
   insert into public.checklist_response select r.*;
   raise exception 'Aceptó rango incorrecto';
  exception when check_violation then assert sqlerrm like 'La respuesta no corresponde%'; end;
  r.period_end:=c.mobile+14;
  begin
   r.submitted_at:='2026-12-30 06:00Z'; r.form_started_at:=r.submitted_at-interval '1 minute';
   insert into public.checklist_response select r.*;
   raise exception 'Aceptó fuera de horario';
  exception when check_violation then assert sqlerrm like '%horario%'; end;
  r.submitted_at:='2026-12-30 15:00Z'; r.form_started_at:=r.submitted_at-interval '1 minute';
  insert into public.checklist_response select r.* returning * into saved;
  assert saved.period_start=date '2026-12-16' and saved.period_end=date '2026-12-31';
  assert saved.submitted_at=r.submitted_at and saved.client_submission_id=r.client_submission_id;
  insert into public.checklist_response select r.* on conflict(client_submission_id) do nothing;
  assert not found;
  r.id:=gen_random_uuid(); r.client_submission_id:=gen_random_uuid();
  r.period_start:='2026-12-16'; r.period_end:='2026-12-31';
  begin
   insert into public.checklist_response select r.*;
   raise exception 'Aceptó duplicado';
  exception when unique_violation then assert sqlerrm like '%límite%'; end;
  -- Un mismo bloque móvil puede cruzar a otra quincena. El 4 de enero
  -- se admite una nueva revisión por su fecha, incluso si la clave se repite.
  r.submitted_at:='2027-01-04 15:00Z'; r.form_started_at:=r.submitted_at-interval '1 minute';
  r.period_start:=case when c.mobile+14 < date '2027-01-04' then c.mobile+15 else c.mobile end;
  r.period_end:=r.period_start+14;
  insert into public.checklist_response select r.* returning * into saved;
  assert saved.period_start=date '2027-01-01' and saved.period_end=date '2027-01-15';
  -- También debe seguir admitiendo la pareja canónica de una app actualizada.
  r.id:=gen_random_uuid(); r.client_submission_id:=gen_random_uuid();
  r.submitted_at:='2027-01-18 15:00Z'; r.form_started_at:=r.submitted_at-interval '1 minute';
  r.period_start:='2027-01-16'; r.period_end:='2027-01-31';
  insert into public.checklist_response select r.* returning * into saved;
  assert saved.period_start=r.period_start and saved.period_end=r.period_end;
  n:=n+1;
 end loop;
 assert n=4;
 raise notice 'OK: % programaciones, validación, reintento y duplicados',n;
end $test$;
rollback;
