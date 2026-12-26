-- Solo para la copia local de Leuro.
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts = on;
do $test$
declare
 p uuid:='6b9a771f-1280-4f05-9d1f-91edf33fddd5';
 tech uuid;
 asset uuid;
 item uuid;
 d date:=(now() at time zone 'America/Lima')::date;
begin
 select id into strict asset from public.equipos where id_property=p and codigo='LEU-FACO-008' and estatus is distinct from 'INACTIVO';
 select u.id into strict tech from public.users u join public.user_properties up on u.id=up.user_id where u.is_active and u.role='TECNICO' and up.property_id=p and public.can_read_property(p,u.id) limit 1;
 perform set_config('request.jwt.claim.sub',(select id::text from public.users where is_active and role='SUPERADMIN' limit 1),true);
 item:=public.manage_extraordinary_inspection(null,p,asset,tech,'revision',d,d,false);
 perform set_config('request.jwt.claim.sub',tech::text,true);
 set local role authenticated;
 assert exists(select from public.list_open_extraordinary_checklists() where id=item);
 perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
 assert not exists(select from public.list_open_extraordinary_checklists() where id=item);
 reset role;
 perform set_config('request.jwt.claim.sub',(select id::text from public.users where is_active and role='SUPERADMIN' limit 1),true);
 perform public.manage_extraordinary_inspection(item,p,asset,tech,'revision 2',d,d+2,false);
 assert exists(select from public.extraordinary_checklist_assignments where id=item and reason='revision 2' and end_date=d+2);
 begin
 perform set_config('request.jwt.claim.sub',tech::text,true);
 perform public.manage_extraordinary_inspection(item,p,asset,tech,'revision 2',d,d+2,true);
 raise exception 'tech deleted';
 exception when insufficient_privilege then null;
 end;
 perform public.manage_extraordinary_inspection(item,p,asset,tech,'revision 2',d,d+2,true);
 assert not exists(select from public.extraordinary_checklist_assignments where id=item);
end;
$test$;
rollback;
