-- Solo Torre Stark local, cierres guardados del 28 y 29.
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
do $test$
declare
  site uuid:='d42ef9f1-2db9-4c57-a623-40066dd79719';
  data jsonb;
  report jsonb;
  revision jsonb;
begin
  assert not has_function_privilege('anon','public.get_operation_report(uuid,date)','execute');
  report:=public.get_operation_report(site,'2026-12-29')->'metrics';
  assert (report->>'percent')::numeric=95 and (report->>'assessed_assets')::int=20;
  assert (report->>'coverage')::numeric=1.98;
  data:=report#>'{snapshot,units}';
  assert (select count(*)=79 and count(distinct u->>'id')=79 from jsonb_array_elements(data) u);
  assert (select count(*)=20 and count(*) filter(where u#>>'{vrf,outside}'='true')=1
    and count(*) filter(where u#>>'{vrf,outside}'='false')=19
    and count(*) filter(where (u->>'score')::numeric=50)=2
    and count(*) filter(where (u->>'score')::numeric=100)=18
    and avg((u->>'score')::numeric)=95
    from jsonb_array_elements(data) u where u#>>'{vrf,number}'='4');
  assert (select count(*)=1 from jsonb_array_elements(data) u where u?'vrf' and u#>>'{vrf,id}' is null);
  assert not exists(select from jsonb_array_elements(data) u where u#>>'{vrf,number}' is distinct from '4' and u->>'score' is not null);
  select public.get_operation_report(site,'2026-12-28')#>'{metrics,snapshot,units}' into revision;
  assert (select count(*)=8 and avg((u->>'score')::numeric)=93.75 from jsonb_array_elements(revision) u where u#>>'{vrf,number}'='3');
  assert not exists(select from jsonb_array_elements(revision) u where u#>>'{vrf,number}'='4');
  assert (public.get_operation_report(site,null)#>>'{metrics,snapshot,day}')::date>='2026-12-29';
  raise notice 'VRV 04, 1 + 19, 95 por ciento, 79 activos, cierre anterior y acceso OK';
end
$test$;
rollback;
