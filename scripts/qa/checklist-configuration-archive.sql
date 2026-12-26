-- Local Leuro fixture. Restore all changes on completion.
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts=on;
do $test$
declare
 p uuid:='6b9a771f-1280-4f05-9d1f-91edf33fddd5';
 t uuid:='4319c29e-7dd4-459e-8825-102fc2f50d07';
 a uuid;
 v public.checklist_property_templates;
 r public.checklist_rooms;
begin
 select id into strict a from public.users where is_active and role='SUPERADMIN' limit 1;
 select * into strict r from public.checklist_rooms where property_id=p and active limit 1;
 select * into strict v from public.checklist_property_templates where property_id=p and equipamento_id=t order by version desc limit 1;
 perform set_config('request.jwt.claim.sub',(select id::text from public.users where role='TECNICO' and is_active limit 1),true);
 begin
   perform public.archive_checklist_configuration(p,'room',r.id,r.version);
   raise exception 'Unexpected access';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',a::text,true);
 begin
   perform public.archive_checklist_configuration(p,'template',t,v.version+1);
   raise exception 'Unexpected deletion';
 exception when raise_exception then if sqlerrm not like 'La plantilla cambió%' then raise; end if;end;
 perform public.archive_checklist_configuration(p,'room',r.id,r.version);
 assert exists(select from public.checklist_room_versions where room_id=r.id and version=r.version);
 assert not exists(select from public.list_checklist_rooms() where id=r.id);
 perform public.save_checklist_room(null,p,r.name,r.system_id,r.asset_ids,r.source_key,r.edition,r.frequency,r.active,0,r.custom_questions);
 raise notice 'Room archived, previous revision retained, name reusable';
 perform public.archive_checklist_configuration(p,'template',t,v.version);
 assert not exists(select from public.current_checklist_property_templates where property_id=p and equipamento_id=t);
 assert exists(select from public.checklist_property_templates where id=v.id and archived_at is not null);
 insert into public.checklist_property_templates(property_id,equipamento_id,version,questions) values(p,t,v.version+1,v.questions);
 assert exists(select from public.current_checklist_property_templates where property_id=p and equipamento_id=t and version=v.version+1);
 raise notice 'Template archive, republish and permissions OK';
end $test$;
rollback;
