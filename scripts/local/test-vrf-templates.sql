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
-- Las dos series comparten la programación y conservan los identificadores
-- iniciales. Los cambios de esta prueba nunca se publican fuera de la transacción.
do $test$
declare
 p uuid:='d42ef9f1-2db9-4c57-a623-40066dd79719';
 original jsonb:=public.gema_vrf_checklist(p,4);
 snapshot jsonb; cond jsonb:=original#>'{templates,condensador}';
 eva jsonb:=original#>'{templates,evaporador_interior}';
 sample uuid; peer uuid; excluded uuid; new_id uuid:=gen_random_uuid(); items jsonb;
begin
 assert not has_function_privilege('anon','public.publish_vrf_template(uuid,text,integer,jsonb)','execute');
 assert not has_table_privilege('authenticated','public.checklist_vrf_templates','insert');
 assert jsonb_array_length(original->'members')=20;
 assert jsonb_array_length(eva->'questions')>=2;
 select (m->>'id')::uuid into sample from jsonb_array_elements(original->'members') m
 where not (m->>'out')::boolean and jsonb_array_length(m->'questions')>1 limit 1;
 select (m->>'id')::uuid into peer from jsonb_array_elements(original->'members') m
 where not (m->>'out')::boolean and (m->>'id')::uuid<>sample and jsonb_array_length(m->'questions')>1 limit 1;
 assert sample is not null and peer is not null;
 excluded:=(eva#>>'{questions,0,id}')::uuid;
 perform public.set_checklist_asset_question(sample,excluded,false);
 items:=jsonb_build_array(jsonb_build_object('id',excluded,'text','QA 1','weight',0.4),
        jsonb_build_object('id',new_id,'text','QA 2','weight',0.6));
 perform public.publish_vrf_template(p,'evaporador_interior',(eva->>'version')::int,items);
 snapshot:=public.gema_vrf_checklist(p,4);
 assert snapshot#>'{templates,condensador}'=cond;
 assert snapshot#>'{templates,evaporador_interior,questions}'=items;
 assert snapshot->'version'<>original->'version';
 assert (select m->'questions' from jsonb_array_elements(snapshot->'members') m where m->>'id'=sample::text)=jsonb_build_array(items->1);
 assert (select m->'questions' from jsonb_array_elements(snapshot->'members') m where m->>'id'=peer::text)=items;
 assert (select m from jsonb_array_elements(original->'members') m where (m->>'out')::boolean)=
        (select m from jsonb_array_elements(snapshot->'members') m where (m->>'out')::boolean);
 begin
   perform public.set_checklist_asset_question(sample,new_id,false);
   assert false,'Exclusión total permitida';
 exception when raise_exception then assert sqlerrm like 'Debe quedar%'; end;
 perform public.set_checklist_asset_question(peer,new_id,false);
 begin
   perform public.publish_vrf_template(p,'evaporador_interior',(eva->>'version')::int,items);
   assert false,'Publicación desactualizada permitida';
 exception when unique_violation then null; end;
 begin
   perform public.publish_vrf_template(p,'condensador',(cond->>'version')::int,jsonb_build_array(items->0));
   assert false,'Peso incompleto permitido';
 exception when sqlstate 'P0015' then null; end;
 begin
   perform public.publish_vrf_template(p,'evaporador_interior',(eva->>'version')::int+1,jsonb_build_array((items->0)||'{"weight":1}'::jsonb));
   assert false,'Plantilla sin preguntas aplicables permitida';
 exception when sqlstate 'P0015' then assert sqlerrm like 'El activo%'; end;
 perform public.publish_vrf_template(p,'condensador',(cond->>'version')::int,jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'text','QA 3','weight',1)));
 snapshot:=public.gema_vrf_checklist(p,4);
 assert snapshot#>'{templates,evaporador_interior,questions}'=items;
 assert snapshot#>>'{templates,condensador,questions,0,text}'='QA 3';
 assert snapshot->'history'=original->'history' and snapshot->'done'=original->'done';
 assert snapshot->'base'=original->'base' and snapshot->'override'=original->'override' and snapshot->'rule'=original->'rule';
 raise notice 'Dos plantillas, excepciones independientes, horario e historial OK';
end $test$;
do $qa$
declare
 p uuid:='d42ef9f1-2db9-4c57-a623-40066dd79719';
 s jsonb:=public.gema_vrf(p); n integer:=(s->>'next')::integer;
 k int:=(s->'serials'->>'EVA')::int; d date:=(now() at time zone 'America/Lima')::date;
 c jsonb; answers jsonb; result jsonb; names text[]:=array['QA Principal','QA Evaporador'];
 expected numeric; bad jsonb; sample text; j integer;
begin
 for i in 1..2 loop
  j:=n+i-1;
  s:=public.gema_vrf(p,jsonb_build_object('version',s->>'version',
   'systems',jsonb_build_array(jsonb_build_object('id',j,'name',names[i])),
   'units',(select jsonb_agg(jsonb_build_object('id','local'||a,'out',a=k,'sys',j,'code',
   case when a=k then 'STARK-VRV-COND-'||lpad(s->'serials'->>'COND',3,'0') else 'STARK-VRV-EVA-'||lpad((a-1)::text,3,'0') end,'place','9')) from generate_series(k,k+19) a)));
  assert (s->'serials'->>'EVA')::int=k+19;
  k:=k+19;
  c:=public.gema_vrf_checklist(p,j);
  assert c->>'reason' is null, c->>'reason';
  assert jsonb_array_length(c->'members')=20;
  assert (select bool_and(jsonb_array_length(m->'questions')=case when (m->>'out')::boolean then 1 else 2 end)
          from jsonb_array_elements(c->'members') m);
  select jsonb_object_agg(m->>'id',jsonb_build_object('status',case when ord=i then 'inoperativo'
    when ord=3 then 'stand_by' else 'operativo' end,'note','Prueba de dependencia',
    'items',(select jsonb_object_agg(q->>'id',jsonb_build_object('ok',true)) from jsonb_array_elements(m->'questions') q)))
    into answers from jsonb_array_elements(c->'members') with ordinality t(m,ord);
  sample:=c->'members'->19->>'id';
  perform pg_temp.test_vrf(p,j,jsonb_build_object('action','draft','version',c->>'version','answers',answers-sample));
  assert jsonb_array_length(public.gema_vrf_checklist(p,j)->'history')=0;
  assert (pg_temp.test_vrf(p,j)->'answers')=answers-sample;
  foreach bad in array array[answers-(c->>'principal'),answers||jsonb_build_object(gen_random_uuid()::text,'{}'::jsonb)] loop
   begin
    perform pg_temp.test_vrf(p,j,jsonb_build_object('action','submit','version',c->>'version','answers',bad));
    raise exception 'Aceptó respuestas incompletas o ajenas';
   exception when others then if sqlerrm not like 'Completa%' and sqlerrm not like 'Respuestas inválidas%' then raise;end if;end;
  end loop;
  perform pg_temp.test_vrf(p,j,jsonb_build_object('action','submit','version',c->>'version','answers',answers));
  result:=public.gema_vrf_checklist(p,j)->'history'->0;
  expected:=case i when 1 then 0 else 97.89 end;
  assert (result->>'score')::numeric=expected;
  if i=1 then
   assert jsonb_array_length(result->'units')=1 and result#>>'{units,0,omitted}'='19';
  else
  assert (select count(distinct u->>'asset')=20 and count(distinct u->>'id')=20
    and count(distinct u->>'code')=20 and count(u->>'ordinal')=20 from jsonb_array_elements(result->'units') u);
  end if;
  assert (select count(*)=1 from public.property_checklist_slots(p,d,d) where code=names[i] and status='on_time');
  assert (select round(sum((public.operation_reading(r)->>'score')::numeric * case when r.equipo_id::text=c->>'principal' then 0.60 else 0.40/19 end),2)=expected from public.checklist_response r
     where r.id in(select (u->>'id')::uuid from jsonb_array_elements(result->'units') u));
  raise notice '%: Respuestas %, 1 cumplimiento, operatividad % %%',names[i],jsonb_array_length(result->'units'),expected;
 end loop;
end $qa$;
rollback;
