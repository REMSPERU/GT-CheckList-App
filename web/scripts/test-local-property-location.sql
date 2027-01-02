-- Solo Supabase local. Se comprueban ambas direcciones y se revierte la prueba.
begin;
do $test$
declare
 actor uuid;
 site uuid:=gen_random_uuid();
 revision integer;
begin
 select id into strict actor from public.users where role='SUPERADMIN' and is_active and archived_at is null limit 1;
 assert not has_function_privilege('authenticated','public.gema_save_property_info(uuid,uuid,integer,jsonb,jsonb)','execute');
 insert into public.properties(id,code,name,address,city,is_active) values(site,'QALOC','Prueba ubicación','QA','Lima',true);
 revision:=public.gema_save_property_info(site,actor,0,null,'{"coords":[-77.02,-12.01],"paths":[]}');
 assert revision=1;
 assert exists(select from public.properties where id=site and latitude=-12.01 and longitude=-77.02 and checklist_location_radius_m is null);
 assert not exists(select from public.property_information where property_id=site and sheet?'coords');
 update public.properties set latitude=-12.02,checklist_location_radius_m=100 where id=site;
 assert public.gema_save_property_info(site,actor,1,'[-77.02,-12.01]','{"coords":[-77.01,-12.01]}') is null;
 assert public.gema_save_property_info(site,actor,0,'[-77.02,-12.02]','{"coords":[-77.01,-12.01]}') is null;
 begin
 perform public.gema_save_property_info(site,actor,1,'[-77.02,-12.02]','{"coords":null}');
 raise exception 'Se eliminó un punto activo';
 exception when invalid_parameter_value then null;end;
 begin
 perform public.gema_save_property_info(site,actor,1,'[-77.02,-12.02]','{"coords":[0,0]}');
 raise exception 'Punto inválido aceptado';
 exception when invalid_parameter_value then null;end;
 revision:=public.gema_save_property_info(site,actor,1,'[-77.02,-12.02]','{"coords":[-77.04,-12.04]}');
 assert revision=2 and exists(select from public.properties where id=site and latitude=-12.04 and longitude=-77.04 and checklist_location_radius_m=100);
end $test$;
rollback;
