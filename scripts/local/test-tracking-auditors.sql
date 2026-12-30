-- Copia local de diciembre, dos auditores de Torre Stark.
begin;
do $$
declare
 a uuid; b uuid; site uuid; tech uuid; d date; own uuid; foreign_notice uuid;
 sid uuid:=gen_random_uuid(); tsid uuid:=gen_random_uuid(); report jsonb;
begin
 select n.auditor,m.auditor,n.property_id,n.technician,n.work_day,n.id,m.id
 into strict a,b,site,tech,d,own,foreign_notice
 from gema_internal.tracking_notices n join gema_internal.tracking_notices m
 using(property_id,work_day,technician)
 where n.auditor<>m.auditor and not n.justified and not m.justified limit 1;
 insert into auth.sessions(id,user_id) values(sid,a),(tsid,tech);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',sid)::text,true);
 report:=public.checklist_tracking(d);
 assert report->'auditors'='[]'::jsonb;
 assert exists(select from jsonb_array_elements(report->'team') t where (t->>'id')::uuid=site);
 assert not exists(select from jsonb_array_elements((report->'items')||(report->'team')) t
    where not public.can_read_property((t->>'id')::uuid,a));
 assert not has_table_privilege('authenticated','gema_internal.tracking_notices','select');
 assert not has_function_privilege('anon','public.tracking_inbox(uuid)','execute');
 begin perform public.tracking_inbox(foreign_notice);raise exception 'Aviso ajeno';
 exception when insufficient_privilege then null; end;
 perform public.tracking_inbox(own);
 assert exists(select from gema_internal.tracking_notices where id=own and read_at is not null);
 assert exists(select from gema_internal.tracking_notices where id=foreign_notice and read_at is null);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',tech,'session_id',tsid)::text,true);
 begin perform public.tracking_inbox();raise exception 'Acceso de técnico';
 exception when insufficient_privilege then null; end;
 perform public.submit_daily_justification(site,d,'QA auditor');
 perform public.submit_daily_justification(site,d,'QA auditor');
 assert (select count(*) from gema_internal.tracking_notices n where n.justified and n.property_id=site
   and n.work_day=d and n.technician=tech and n.auditor in(a,b))=2;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',sid)::text,true);
 assert exists(select from jsonb_array_elements(public.tracking_inbox()->'items') i
   where (i->>'property_id')::uuid=site and (i->>'justified')::boolean);
 assert exists(select from jsonb_array_elements(public.checklist_tracking(d)->'team') t
   where t->'reason'->>'message'='QA auditor');
 update public.user_properties set expires_at=now()-interval '1 day' where user_id=a;
 assert (public.tracking_inbox()->>'count')::int=0;
 report:=public.checklist_tracking(d);
 assert report->'items'='[]'::jsonb and report->'team'='[]'::jsonb and report->'days'='[]'::jsonb;
 raise notice 'OK avisos, permisos, reintento y revocación';
end $$;
rollback;
