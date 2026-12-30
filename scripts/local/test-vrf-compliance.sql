-- Torre Stark local. El 29/12 el sistema 04 tuvo una revisión de 20 unidades.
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
  d date:='2026-12-29';
  r jsonb;
  item jsonb;
  run uuid;
  today date:=(now() at time zone 'America/Lima')::date;
begin
  assert not has_function_privilege('anon','public.gema_vrf_compliance_entry(uuid,uuid)','execute');
  assert not has_function_privilege('anon','public.property_checklist_entries(uuid,date,date)','execute');
  select g into strict r from jsonb_array_elements(public.get_property_checklist_overview(site,d,d)->'groups') g
    where g->'vrf_systems'<>'null';
  assert r->>'on_time'='1' and r->>'overdue'='2' and jsonb_array_length(r->'vrf_systems')=3;
  assert (select count(*) from public.property_checklist_slots(site,d,today))=
         (select count(*) from public.property_checklist_entries(site,d,today));
  r:=public.get_property_checklist_report(site,d,d,p_code=>'STARK-AA-VRV-04');
  assert r->>'count'='1';
  item:=r#>'{items,0}';
  assert item#>>'{vrf,outside}'='1' and item#>>'{vrf,inside}'='19';
  run:=(item#>>'{vrf,response}')::uuid;
  assert jsonb_array_length(public.gema_vrf_compliance_entry(site,run)->'units')=20;
  assert public.gema_vrf_compliance_entry(site,run)#>>'{units,0,current_code}'='STARK-VRV-COND-004';
  assert public.gema_vrf_compliance_entry(site,run)#>>'{units,0,code}'='STARK-VRF-024';
  assert public.gema_vrf_compliance_entry(site,gen_random_uuid()) is null;
  r:=public.get_checklist_portfolio(d,d,site,p_code=>'STARK-AA-VRV-04');
  assert r->>'count'='1' and r#>>'{types,0,is_vrf}'='true';
  r:=public.get_checklist_portfolio(d,d,site,(item->>'system_id')::uuid,p_frequency=>item->>'frequency',p_detail=>item);
  assert r->>'count'='3' and jsonb_array_length(r->'items')=3;
  assert not exists (select from public.property_checklist_entries(site,today,today)
     where vrf->>'num'='2' or (vrf->>'num'='4' and status='pending' and vrf->>'inside' is distinct from '19'));
  raise notice 'Cierre 29, detalle 04, 20 unidades, consolidado, hoy y permisos OK';
end
$test$;
rollback;
