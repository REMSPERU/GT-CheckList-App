begin;
do $test$
declare actor uuid; p uuid; r text; x uuid; y uuid; a uuid; b uuid; invalid uuid; n bigint;
begin
 select id into actor from public.users where role='SUPERADMIN' and is_active and archived_at is null limit 1;
 select id into p from public.properties where code='STARK' and is_active;
 assert p is not null and actor is not null;
 select count(*) into n from public.gema_account_history;
 foreach r in array array['AUDITOR','TECNICO'] loop
   select id into x from public.users u where role::text=r and is_active and archived_at is null and not exists(select from public.user_properties where user_id=u.id and property_id=p) limit 1;
   select id into y from public.users u where role::text=r and is_active and archived_at is null and u.id<>x and not exists(select from public.user_properties where user_id=u.id and property_id=p) limit 1;
   assert x is not null and y is not null;
   select id into invalid from public.users where is_active and role::text=case when r='AUDITOR' then 'TECNICO' else 'AUDITOR' end limit 1;
   insert into public.user_properties(user_id,property_id,assigned_by,assigned_at,expires_at)
    values(x,p,actor,now()-interval '5 days',now()-interval '1 day');
   assert not public.has_audit_property_assignment(p,x);
   perform public.gema_change_property_member(actor,p,r,null,x);
   assert public.has_audit_property_assignment(p,x);
   select id into a from public.user_properties where property_id=p and user_id=x;
   assert a is not null;
   begin
     perform public.gema_change_property_member(actor,p,r,a,invalid);
     raise exception 'wrong role accepted';
   exception when raise_exception then
     assert sqlerrm='invalid member';
   end;
   assert exists(select from public.user_properties where id=a);
   perform public.gema_change_property_member(actor,p,r,a,y);
   assert not exists(select from public.user_properties where id=a);
   select id into b from public.user_properties where property_id=p and user_id=y;
   assert b is not null;
   perform public.gema_change_property_member(actor,p,r,b,null);
   assert not exists(select from public.user_properties where id=b);
 end loop;
 assert (select count(*) from public.gema_account_history)=n+8;
end $test$;
rollback;