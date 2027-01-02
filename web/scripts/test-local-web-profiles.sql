begin;
do $$
declare jose uuid:='c1a126a3-a085-42e3-88f3-0a016563cd9a'; leu uuid:='6b9a771f-1280-4f05-9d1f-91edf33fddd5'; sid text; other text; legacy integer;
begin
 select count(*) into legacy from public.user_properties where user_id=jose;
 sid:=gen_random_uuid()::text; other:=gen_random_uuid()::text;
 insert into auth.sessions(id,user_id) values(sid::uuid,jose),(other::uuid,jose);
 perform public.gema_web_profile(jose,sid,'AUDITOR');
 perform set_config('request.jwt.claims',json_build_object('sub',jose,'session_id',sid,'role','authenticated')::text,true);
 assert public.get_user_role()='AUDITOR' and not public.is_supervisor_or_admin();
 assert public.can_read_property(leu) and (select count(*) from public.properties where public.can_read_property(id))=1;
 assert public.is_auditor_user() and public.has_audit_property_assignment(leu);
 perform public.tracking_inbox();
 perform public.checklist_tracking(current_date-1);
 begin perform public.gema_web_profile(jose,sid,'SUPERVISOR'); raise exception 'invalid role'; exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claims',json_build_object('sub',jose,'session_id',other,'role','authenticated')::text,true);
 assert public.get_user_role()='SUPERADMIN';
 assert (select role from public.users where id=jose)='SUPERADMIN';
 assert (select count(*) from public.user_properties where user_id=jose)=legacy;
 assert public.gema_web_session_profile(jose,other)->'profile'->>'role'='SUPERADMIN';
 assert public.gema_web_profile(jose,other)->'profile'->>'role'='AUDITOR';
 delete from public.web_audit_assignments where user_id=jose;
 assert not public.can_read_property(leu) and public.get_user_role()='AUDITOR';
 perform public.gema_web_profile(jose,other,'SUPERADMIN');
 assert public.get_user_role()='SUPERADMIN' and public.is_supervisor_or_admin();
end $$;
rollback;
begin;
do $$
declare u record; sid text; acct uuid:='c1a126a3-a085-42e3-88f3-0a016563cd9a'; site uuid:='6b9a771f-1280-4f05-9d1f-91edf33fddd5';
begin
 for u in select id,role from public.users where is_active and role in ('AUDITOR','TECNICO','SUPERADMIN','SUPERVISOR') loop
 perform set_config('request.jwt.claims',json_build_object('sub',u.id,'session_id',gen_random_uuid(),'role','authenticated')::text,true);
 assert public.get_user_role()=u.role;
 if u.role in ('TECNICO','AUDITOR') then
 assert not public.is_supervisor_or_admin();
 assert not exists(select from public.properties p where public.can_read_property(p.id) and not exists(select from public.user_properties a where a.user_id=u.id and a.property_id=p.id));
 end if;
 end loop;
 sid:=gen_random_uuid()::text;
 insert into auth.sessions(id,user_id) values(sid::uuid,acct);
 perform public.gema_web_profile(acct,sid,'AUDITOR');
 perform set_config('request.jwt.claims',json_build_object('sub',acct,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;
 assert (select count(*) from public.properties)=1;
 assert exists(select from public.equipos where id_property=site);
 assert not exists(select from public.equipos where id_property<>site);
 assert not has_function_privilege('authenticated','public.gema_web_profile(uuid,text,text)','execute');
 assert not has_table_privilege('authenticated','public.web_audit_assignments','insert');
 assert (select count(*) from public.list_equipment_active_properties())=1;
 reset role;
end $$;
rollback;

-- Use isolated session ids so tests never depend on a user's open browser.
begin;
do $$
declare
 admin_id uuid:='c1a126a3-a085-42e3-88f3-0a016563cd9a';
 leu uuid:='6b9a771f-1280-4f05-9d1f-91edf33fddd5';
 sup uuid; tech uuid; other uuid; sid uuid:=gen_random_uuid(); assignment uuid; affected integer;
begin
 select id into sup from public.users where is_active and role='SUPERVISOR' limit 1;
 select a.user_id into tech from public.user_properties a join public.users u on u.id=a.user_id where u.role='TECNICO' and u.is_active and a.property_id=leu limit 1;
 select id into other from public.properties where id<>leu and is_active limit 1;
 assert sup is not null and tech is not null and other is not null;
 insert into auth.sessions(id,user_id) values(sid,sup);
 perform set_config('request.jwt.claims',json_build_object('sub',sup,'session_id',sid,'role','authenticated')::text,true);
 assert public.get_user_role()='SUPERVISOR';
 assert public.gema_web_profile(admin_id,sid::text) is null;
 begin perform public.gema_web_profile(sup,sid::text,'SUPERADMIN');raise exception 'invalid promotion';exception when insufficient_privilege then null;end;
 perform public.gema_change_property_member(admin_id,leu,'AUDITOR',null,sup);
 select id into assignment from public.web_audit_assignments where user_id=sup and property_id=leu;
 assert assignment is not null and exists(select from gema_internal.tracking_auditors where auditor=sup and site=leu);
 assert public.gema_web_profile(sup,sid::text,'AUDITOR')->'profile'->>'role'='AUDITOR';
 set local role authenticated;
 assert public.get_user_role()='AUDITOR';
 update public.properties set address=address where id=leu;
 get diagnostics affected=row_count;assert affected=1;
 update public.properties set address=address where id=other;
 get diagnostics affected=row_count;assert affected=0;
 reset role;
 perform public.gema_change_property_member(admin_id,leu,'AUDITOR',assignment,null);
 assert not public.can_read_property(leu);
 assert not exists(select from gema_internal.tracking_auditors where auditor=sup and site=leu);
 assert public.gema_web_profile(sup,sid::text,'SUPERVISOR')->'profile'->>'role'='SUPERVISOR';
 assert public.can_read_property(other);
 perform set_config('request.jwt.claims',json_build_object('sub',tech,'session_id',gen_random_uuid(),'role','authenticated')::text,true);
 set local role authenticated;
 assert public.get_user_role()='TECNICO' and public.can_read_property(leu);
 update public.properties set address=address where id=leu;
 get diagnostics affected=row_count;assert affected=0;
 reset role;
end $$;
rollback;
