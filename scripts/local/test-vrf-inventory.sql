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
set local role authenticated;
savepoint initial_state;
do $technical$
declare
 p uuid:='d42ef9f1-2db9-4c57-a623-40066dd79719'; snap jsonb:=public.gema_vrf(p);
 n text:=snap->>'next'; ref text:=snap->>'prefix'||'-AA-VRV-'||lpad(n,greatest(2,length(n)),'0');
 serial text:=snap->'serials'->>'EVA'; code text:=(snap->>'prefix')||'-VRV-EVA-'||lpad(serial,greatest(3,length(serial)),'0');
 tech jsonb:='{"marca":"QA","modelo":"V","serie":"LOCAL-3","capacidad":12000,"unidad_enfriamiento":"BTU/h","voltaje":220,"anio_operacion":2023,"refrigerante":"R-410A"}';
 cmd jsonb; result jsonb;
begin
 cmd:=jsonb_build_object('version',snap->>'version','systems',jsonb_build_array(jsonb_build_object('id',n,'name',ref)),
 'units',jsonb_build_array(jsonb_build_object('id','local-qa','sys',n,'code',code,'place','9','zone','Oficinas','out',false,'technical',tech)));
 begin
   perform public.gema_vrf(p,cmd #- '{units,0,technical,unidad_enfriamiento}');
   raise exception 'Capacidad sin unidad aceptada';
 exception when others then if sqlerrm not like 'Revisa la ficha%' then raise; end if; end;
 result:=public.gema_vrf(p,cmd);
 assert exists(select from jsonb_array_elements(result->'systems') x where x->>'id'=n and x->>'name'=ref);
 assert exists(select from public.equipos e where e.id_property=p and e.codigo=code and e.ubicacion='9' and e.detalle_ubicacion='Oficinas'
   and e.equipment_detail @> tech and e.equipment_detail->>'tipo'='evaporador_interior');
 raise notice 'Ficha VRV y nombre automático correctos';
end $technical$;
rollback to initial_state;
do $$
declare
 p uuid:='d42ef9f1-2db9-4c57-a623-40066dd79719'; s jsonb:=public.gema_vrf(p); old jsonb:=s;
 initial_count int:=jsonb_array_length(s->'units'); n text:=s->>'next'; serial_start int:=(s->'serials'->>'EVA')::int;
 prior_free int:=(select count(*) from jsonb_array_elements(s->'units') x where x->>'sys'='');
 prior_second int:=(select count(*) from jsonb_array_elements(s->'units') x where x->>'sys'='2');
 uid uuid:=(select (x->>'id')::uuid from jsonb_array_elements(s->'units') x where x->>'sys'='1' and x->>'kind'='evaporador_interior' limit 1); rep uuid; b uuid:=gen_random_uuid(); today date:=(now() at time zone 'America/Lima')::date;
begin
 assert initial_count>=14 and uid is not null and prior_second>0;
 s:=public.gema_vrf(p,jsonb_build_object('version',s->>'version','systems',jsonb_build_array(jsonb_build_object('id',n,'name','Prueba')),
 'units',(select jsonb_agg(jsonb_build_object('id','local'||i,'out',i=serial_start,'sys',n,'code',case when i=serial_start then 'STARK-VRV-COND-'||lpad(s->'serials'->>'COND',3,'0') else 'STARK-VRV-EVA-'||lpad((i-1)::text,3,'0') end,'place','18','brand','TEST','model','demo')) from generate_series(serial_start,serial_start+20) i)));
 assert jsonb_array_length(s->'units')=initial_count+21;
 assert (s->'serials'->>'EVA')::int=serial_start+20;
 assert (s->'serials'->>'COND')::int=(old->'serials'->>'COND')::int+1;
 raise notice 'create 21 ok';
 begin
 perform public.gema_vrf(p,jsonb_build_object('version',old->>'version'));
 raise exception 'stale accepted';
 exception when others then if sqlerrm not like 'El inventario cambió%' then raise; end if;end;
 begin
 perform public.gema_vrf(p,jsonb_build_object('version',s->>'version','systems',jsonb_build_array(jsonb_build_object('id',n,'name','duplicado')),'units',jsonb_build_array(jsonb_build_object('id','00000000-0000-0000-0000-000000000000','sys',n))));
 raise exception 'bad accepted';
 exception when others then if sqlerrm not like 'Activo incompatible%' then raise; end if; end;
 assert public.gema_vrf(p)=s;
 s:=public.gema_vrf(p,jsonb_build_object('version',s->>'version','systems',jsonb_build_array(jsonb_build_object('id',n,'name','Prueba 2')),'units',(select jsonb_agg(jsonb_build_object('id',x->>'id','sys',n)) from jsonb_array_elements(s->'units') x where x->>'sys'='2')));
 assert (select count(*) from jsonb_array_elements(s->'units') x where x->>'sys'=n)=prior_second+21;
 s:=public.gema_vrf(p,jsonb_build_object('version',s->>'version','systems',jsonb_build_array(jsonb_build_object('id',n,'removed',true))));
 assert (select count(*) from jsonb_array_elements(s->'units') x where x->>'sys'='')=prior_free+prior_second+21;
 raise notice 'conflict, atomicity, rename, bulk and delete ok';
 select (x->>'id')::uuid into strict rep from jsonb_array_elements(s->'units') x where x->>'code'='STARK-VRV-EVA-'||lpad(serial_start::text,3,'0');
 perform public.gema_move_assets(jsonb_build_object('action','Baja','reason','Reemplazo','date',today,'group',b,'items',jsonb_build_array(jsonb_build_object('id',uid,'replacement',jsonb_build_object('id',rep)))));
 s:=public.gema_vrf(p);
 assert jsonb_array_length(s->'units')=initial_count+20;
 assert exists(select from jsonb_array_elements(s->'units') x where x->>'id'=rep::text and x->>'suggestion'='1');
 s:=public.gema_vrf(p,jsonb_build_object('version',s->>'version','units',jsonb_build_array(jsonb_build_object('id',rep,'sys','1'))));
 perform public.gema_move_assets(jsonb_build_object('action','Reactivación','reason','Retorno al servicio','date',today,'group',gen_random_uuid(),'items',jsonb_build_array(jsonb_build_object('id',uid,'previous',b))));
 s:=public.gema_vrf(p);
 assert exists(select from jsonb_array_elements(s->'units') x where x->>'id'=uid::text and x->>'sys'='');
 assert exists(select from jsonb_array_elements(s->'units') x where x->>'id'=rep::text and x->>'sys'='1');
 raise notice 'retire, replacement, reactivate ok';
end $$;
rollback to initial_state;
do $$declare p uuid:='d42ef9f1-2db9-4c57-a623-40066dd79719';s jsonb:=public.gema_vrf(p);uid uuid:=(s->'units'->0->>'id')::uuid; b uuid:=gen_random_uuid(); today date:=(now() at time zone 'America/Lima')::date;bad jsonb;begin
 foreach bad in array array[
 '{"units":[{"id":"local21","sys":"1","place":"18","out":true,"code":"STARK-VRV-EVA-098"}]}'::jsonb,
 '{"units":[{"id":"local22","sys":"1","place":"18","out":false,"code":"STARK-VRV-COND-099"}]}'::jsonb,
 '{"systems":[{"id":"3","name":"sistema vrf 01"}]}'::jsonb,
 '{"units":[{"id":"local20","sys":"1","place":"18","out":true,"code":"STARK-VRF-002"}]}'::jsonb,
 jsonb_build_object('units',jsonb_build_array(jsonb_build_object('id',uid,'sys','99'))),
 jsonb_build_object('units',jsonb_build_array(jsonb_build_object('id',uid,'sys','1'),jsonb_build_object('id',uid,'sys','2')))]
 loop
 begin perform public.gema_vrf(p,bad||jsonb_build_object('version',s->>'version'));raise exception 'bad accepted'; exception when others then if sqlerrm='bad accepted' then raise; end if;raise notice '%',sqlerrm;end;
 end loop;
 perform public.gema_move_assets(jsonb_build_object('action','Baja programada','reason','Retiro definitivo','date',today+1,'group',b,'items',jsonb_build_array(jsonb_build_object('id',uid))));
 assert exists(select from jsonb_array_elements(public.gema_vrf(p)->'units') x where x->>'id'=uid::text and x->>'sys'='1');
 perform public.gema_move_assets(jsonb_build_object('action','Cancelación','reason','Se mantiene en uso','date',today,'group',gen_random_uuid(),'items',jsonb_build_array(jsonb_build_object('id',uid,'previous',b))));
 assert exists(select from jsonb_array_elements(public.gema_vrf(p)->'units') x where x->>'id'=uid::text and x->>'sys'='1');
 perform set_config('request.jwt.claims','{}',true);
 begin perform public.gema_vrf(p);raise exception 'read';exception when insufficient_privilege then raise notice 'denied';end;
end $$;
rollback;