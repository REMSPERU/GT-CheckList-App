-- Torre Stark local. Los envíos, horarios y cierres de prueba se revierten.
\set ON_ERROR_STOP on
begin;
do $$declare actor uuid;sid uuid;begin
 select u.id,s.id into strict actor,sid from public.users u join auth.sessions s on s.user_id=u.id
 where u.is_active and u.role='SUPERADMIN' and public.gema_web_session_is_active(u.id,s.id::text) limit 1;
 perform set_config('request.jwt.claims',json_build_object('sub',actor,'session_id',sid,'role','authenticated')::text,true);
 assert not has_function_privilege('anon','public.gema_vrf(uuid,jsonb)','execute');
end $$;


set local plpgsql.check_asserts=on;
-- Normalizar los dos casos de prueba sin alterar el inventario al finalizar.
update gema_internal.vrf_systems set removed=true where site='d42ef9f1-2db9-4c57-a623-40066dd79719' and num>2;
insert into gema_internal.vrf_links(asset,site,num)
select id,id_property,case when codigo='STARK-VRV-COND-001' or codigo between 'STARK-VRV-EVA-001' and 'STARK-VRV-EVA-006' then 1 else 2 end
from public.equipos where id_property='d42ef9f1-2db9-4c57-a623-40066dd79719' and (codigo in ('STARK-VRV-COND-001','STARK-VRV-COND-005') or codigo between 'STARK-VRV-EVA-001' and 'STARK-VRV-EVA-012')
on conflict(asset) do update set num=excluded.num;
-- Solo durante esta transacción de prueba. La web carece de permisos de envío.
create function pg_temp.test_vrf(p uuid,n integer,cmd jsonb default '{}')
returns jsonb language sql security definer set search_path='' as $$
 select gema_internal.gema_vrf_checklist(p,n,cmd);
$$;

set local role authenticated;
savepoint horaires;
do $$
declare p uuid:='d42ef9f1-2db9-4c57-a623-40066dd79719'; c jsonb;
begin
 assert not has_function_privilege('anon','public.gema_vrf_checklist(uuid,integer,jsonb)','execute');
 c:=public.gema_vrf_checklist(p,1);

 c:=public.gema_vrf_checklist(p,1,'{"action":"schedule","frequency":"SEMANAL","start":"01:00","end":"23:00"}');
 assert c->'rule'->>'frequency'='SEMANAL' and (c->>'override')::boolean;
 assert public.gema_vrf_checklist(p,2)->'rule'->>'frequency'='DIARIA';
 c:=public.gema_vrf_checklist(p,1,'{"action":"inherit"}');
 assert c->'rule'->>'frequency'='DIARIA' and not (c->>'override')::boolean;
end $$;
rollback to horaires;
do $test$
declare p uuid:='d42ef9f1-2db9-4c57-a623-40066dd79719'; c jsonb; a jsonb; prev jsonb; d date:=(now() at time zone 'America/Lima')::date; i int; saved jsonb;
begin
 assert (select count(*) from public.property_checklist_slots(p,d,d) where category='Sistemas VRV/VRF')=2;
 for i in 1..2 loop
 c:=public.gema_vrf_checklist(p,i);
 assert c->>'reason' is null,c->>'reason';
 select jsonb_object_agg(m->>'id',jsonb_build_object(
  'status',case when (i=1 and m->>'id'=c->>'principal') or (i=2 and ord=2) then 'inoperativo' when ord=3 then 'stand_by' else 'operativo' end,
  'note','Prueba local',
  'items',(select jsonb_object_agg(q->>'id',jsonb_build_object('ok',true)) from jsonb_array_elements(m->'questions') q)))
 into a from jsonb_array_elements(c->'members') with ordinality t(m,ord);
 perform pg_temp.test_vrf(p,i,jsonb_build_object('action','draft','version',c->>'version','answers',a));
 assert pg_temp.test_vrf(p,i)->'answers'=a;
 assert (select count(*) from public.property_checklist_slots(p,d,d) where category='Sistemas VRV/VRF' and status='pending')=3-i;
 if i=1 then
  a:=jsonb_build_object(c->>'principal',a->(c->>'principal'));
 else
 begin
 perform pg_temp.test_vrf(p,i,jsonb_build_object('action','submit','version',c->>'version','answers',a-(c->'members'->6->>'id')));
 raise exception 'incompleto';
 exception when others then if sqlerrm not like 'Completa%' then raise; end if;end;
 end if;
 saved:=jsonb_build_object('action','submit','version',c->>'version','answers',a);
 perform pg_temp.test_vrf(p,i,saved);
 prev:=public.gema_vrf_checklist(p,i);
 assert (prev->>'done')::int=1;
 assert jsonb_array_length(prev#>'{history,0,units}')=case when i=1 then 1 else 7 end;
 assert (prev#>>'{history,0,units,0,omitted}')::int=case when i=1 then 6 else 0 end;
 assert (prev->'history'->0->>'score')::numeric=case when i=1 then 0 else 93.33 end;
 begin perform pg_temp.test_vrf(p,i,saved);raise exception 'duplicado';exception when others then if sqlerrm<>'Periodo completado' then raise;end if; end;
 end loop;
 assert (select count(*) from property_checklist_slots(p,d,d) where category='Sistemas VRV/VRF' and status='on_time')=2;
 raise notice '2 sistemas cumplidos, 8 respuestas, 0 y 93.33';
end $test$;

reset role;
-- Copias temporales del cierre de hoy, sin adelantar el reloj ni persistir resultados.
do $$
declare p uuid:='d42ef9f1-2db9-4c57-a623-40066dd79719'; d date:=(now() at time zone 'America/Lima')::date; fn text; def text; scores numeric[];
begin
 foreach fn in array array['operation_close','compliance_close'] loop
  def:=pg_get_functiondef(('public.'||fn||'(date)')::regprocedure);
  def:=replace(def,'FUNCTION public.', 'FUNCTION pg_temp.');
  def:=replace(def,'cutoff>statement_timestamp()','false');
  def:=replace(def,'where root.created_at is null or root.created_at<cutoff',format('where a.property_id=%L and (root.created_at is null or root.created_at<cutoff)',p));
  def:=replace(def,'where (not exists(select from public.equipamentos',format('where s.property_id=%L and (not exists(select from public.equipamentos',p));
  execute def;
  execute format('select pg_temp.%I($1)',fn) using d;
 end loop;
 select array_agg(score order by score) into scores from (
 select round(sum((u->>'score')::numeric*(u->>'weight')::numeric)/nullif(sum((u->>'weight')::numeric),0),2) score
 from public.operation_closures c cross join lateral jsonb_array_elements(c.result->'units') u
 where property_id=p and work_day=d and c.leaves->(u->>'id')->>'vrf' is not null
 group by c.leaves->(u->>'id')->>'vrf' having count(*)=7) t;
 assert scores=array[0,93.33]::numeric[];
 assert (select count(*) from public.compliance_slots where property_id=p and work_day=d and category='Sistemas VRV/VRF' and status='on_time')=2;
 raise notice 'Cierres verificados';
end $$;
rollback;
