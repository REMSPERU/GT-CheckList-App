-- Exclusivo para la copia local de Torre Stark con los sistemas iniciales y ejemplos adicionales.
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts=on;
do $$declare actor uuid;sid uuid;begin
 select u.id,s.id into strict actor,sid from public.users u join auth.sessions s on s.user_id=u.id
 where u.is_active and u.role='SUPERADMIN' and public.gema_web_session_is_active(u.id,s.id::text) limit 1;
 perform set_config('request.jwt.claims',json_build_object('sub',actor,'session_id',sid,'role','authenticated')::text,true);
 assert not has_function_privilege('anon','public.gema_vrf(uuid,jsonb)','execute');
end $$;
-- Solo durante esta transacción de prueba. La web carece de permisos de envío.
create function pg_temp.test_vrf(p uuid,n integer,cmd jsonb default '{}')
returns jsonb language sql security definer set search_path='' as $$
 select gema_internal.gema_vrf_checklist(p,n,cmd);
$$;

set local role authenticated;
savepoint stark;
do $test$
declare p uuid:='d42ef9f1-2db9-4c57-a623-40066dd79719'; s jsonb:=public.gema_vrf(p);
 uid uuid; spare uuid; old_code text; old_number integer; repl jsonb; item jsonb;
 before_history jsonb; before_lead uuid; c jsonb;
begin
 assert not has_function_privilege('anon','public.gema_vrf_replace(uuid,uuid,jsonb,text)','execute');
 select (x->>'id')::uuid,x->>'code',(x->>'ordinal')::int into strict uid,old_code,old_number
 from jsonb_array_elements(s->'units') x where x->>'code'='STARK-VRV-EVA-037';
 select (x->>'id')::uuid into strict spare from jsonb_array_elements(s->'units') x where x->>'code'='STARK-VRV-COND-005';
 c:=public.gema_vrf_checklist(p,4);
 assert jsonb_array_length(c->'members')=20 and jsonb_array_length(c->'history')>=1;
 before_history:=c->'history'; before_lead:=(c->>'principal')::uuid;
 assert old_number is not null;
 assert (select count(distinct x->>'code')=20 from jsonb_array_elements(c->'members') x);
 assert (select count(distinct x->>'ordinal')=19 from jsonb_array_elements(c->'members') x where x->>'out'='false');
 foreach item in array array[jsonb_build_object('id',spare),jsonb_build_object('id',uid),jsonb_build_object('id',gen_random_uuid())] loop
  begin
    perform public.gema_vrf_replace(p,uid,item,s->>'version'); raise exception 'Reemplazo inválido aceptado';
  exception when others then if sqlerrm not like 'Elige otra unidad%' then raise;end if; end;
 end loop;
 assert public.gema_vrf(p)=s;
 s:=public.gema_vrf_replace(p,uid,'{"id":"new","place":"18","brand":"QA","model":"QA-VRF"}',s->>'version');
 select x into strict repl from jsonb_array_elements(s->'units') x where x->>'model'='QA-VRF';
 assert repl->>'sys'='4' and repl->>'code' like 'STARK-VRV-EVA-%' and repl->>'code'<>old_code and (repl->>'ordinal')::int<>old_number;
 assert not exists(select from jsonb_array_elements(s->'units') x where x->>'id'=uid::text);
 assert exists(select from public.equipos where id=uid and estatus='INACTIVO' and codigo=old_code);
 c:=public.gema_vrf_checklist(p,4);
 assert c->'history'=before_history and jsonb_array_length(c->'members')=20;
 assert exists(select from jsonb_array_elements(c->'history'->0->'units') x
   join public.checklist_response r on r.id=(x->>'id')::uuid
   where r.equipo_id=uid and x->>'code'=r.equipo_codigo);
 assert c->>'principal'=before_lead::text;
 raise notice '1 + 19, bajas, historial, códigos y validaciones OK';
 c:=public.gema_vrf_checklist(p,4,'{"action":"schedule","frequency":"SEMANAL","start":"01:00","end":"23:00"}');
 s:=public.gema_vrf_replace(p,before_lead,jsonb_build_object('id',spare),s->>'version');
 c:=public.gema_vrf_checklist(p,4);
 assert c->>'principal'=spare::text and jsonb_array_length(c->'members')=20;
 assert c->'history'=before_history;
 assert exists(select from jsonb_array_elements_text(s->'log') l where l like '%Reemplazo de STARK-VRV-COND-004 por STARK-VRV-COND-005%');
 raise notice 'Nuevo condensador, programación, trazabilidad OK';
end $test$;
-- El horario se consulta con el instante de inicio de cada solicitud.
do $$declare c jsonb:=public.gema_vrf_checklist('d42ef9f1-2db9-4c57-a623-40066dd79719',4); begin
 assert (c->>'override')::boolean and c->'rule'->>'frequency'='SEMANAL', (c->'rule')::text;
end $$;
rollback to stark;
do $test$
declare p uuid:='d42ef9f1-2db9-4c57-a623-40066dd79719'; s jsonb:=public.gema_vrf(p); a jsonb; uid uuid; n int; stale text:=s->>'version';c jsonb;
begin
 select (x->>'id')::uuid,(x->>'ordinal')::int into strict uid,n from jsonb_array_elements(s->'units') x where x->>'code'='STARK-VRV-EVA-037';
 s:=public.gema_vrf(p,jsonb_build_object('version',stale,'units',jsonb_build_array(jsonb_build_object('id',uid,'sys','1'))));
 assert exists(select from jsonb_array_elements(s->'units') x where x->>'id'=uid::text and x->>'sys'='1' and x->>'code'='STARK-VRV-EVA-037' and (x->>'ordinal')::int=n);
 begin perform public.gema_vrf_replace(p,uid,'{"id":"new","place":"18"}',stale);raise exception 'Edición obsoleta aceptada';
 exception when others then if sqlerrm not like 'El inventario cambió%' then raise;end if;end;
 c:=public.gema_vrf_checklist(p,1);
 if c->>'reason' is null then
  a:=jsonb_build_object(uid::text,jsonb_build_object('status','operativo'));
  perform pg_temp.test_vrf(p,1,jsonb_build_object('action','draft','answers',a,'version',c->>'version'));
  begin perform public.gema_vrf_replace(p,uid,'{"id":"new","place":"18"}',s->>'version');raise exception 'Borrador ignorado';
  exception when others then if sqlerrm not like 'Hay un checklist%' then raise;end if;end;
  assert (pg_temp.test_vrf(p,1)->'answers')=a;
  raise notice 'Borrador protegido OK';
 end if;
 perform set_config('request.jwt.claims','{}',true);
 begin perform public.gema_vrf_replace(p,uid,'{}',null);raise exception 'Anónimo aceptado';exception when insufficient_privilege then raise notice 'Anónimo rechazado OK';end;
end $test$;
rollback;
