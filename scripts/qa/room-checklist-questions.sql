-- Local fixture for Leuro. Keep real templates, rooms and exceptions intact.
\set ON_ERROR_STOP on
begin;
set local plpgsql.check_asserts=on;
do $qa$
declare
 p uuid:='6b9a771f-1280-4f05-9d1f-91edf33fddd5';
 a uuid;
 t uuid;
 asset public.equipos;
 sys uuid;
 q uuid:='6c396613-fc03-545d-bc0b-90d9ee5d0631';
 questions jsonb;
 changed jsonb;
 room uuid;
 sample public.checklist_rooms;
 original jsonb;
 submission uuid:=gen_random_uuid();
 d date:=(now() at time zone 'America/Lima')::date;
 photo text;
 payload jsonb;
begin
 select id into strict a from public.users where is_active and role='SUPERADMIN' limit 1;
 select id into strict t from public.users where is_active and role='TECNICO' and public.has_audit_property_assignment(p,id) limit 1;
 perform set_config('request.jwt.claim.sub',a::text,true);
 select * into strict asset from public.equipos where id_property=p and codigo='LEU-FACO-002';
 select id_sistema into strict sys from public.equipamentos where id=asset.id_equipamento;
 perform public.set_checklist_asset_question(asset.id,q,true);
 assert not (select q=any(checklist_excluded_question_ids) from public.equipos where id=asset.id);
 perform public.set_checklist_asset_question(asset.id,q,false);
 assert (select q=any(checklist_excluded_question_ids) from public.equipos where id=asset.id);
 raise notice 'Saved and re-read both applicability states';
 select * into strict sample from public.checklist_rooms where property_id=p and active limit 1;
 select l.questions into strict original from public.checklist_template_library l where l.source_key=sample.source_key and l.edition=sample.edition;
 questions:=jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'text','Pregunta local','weight',1));
 changed:=jsonb_set(questions,'{0,text}','"Pregunta revisada"');
 perform public.save_checklist_room(sample.id,p,sample.name,sample.system_id,sample.asset_ids,sample.source_key,sample.edition,sample.frequency,sample.active,sample.version,questions);
 assert (select custom_questions=questions from public.checklist_rooms where id=sample.id);
 assert (select l.questions=original from public.checklist_template_library l where l.source_key=sample.source_key and l.edition=sample.edition);
 begin
   perform public.save_checklist_room(null,p,'QA invalido',sys,array[asset.id],null,null,'DIARIA',true,0,jsonb_set(questions,'{0,weight}','0.6'));
   raise exception 'accepted bad weights';
 exception when raise_exception then if sqlerrm not like 'Revisa las preguntas%' then raise; end if;
 end;
 room:=public.save_checklist_room(null,p,'QA '||submission,sys,array[asset.id],null,null,'DIARIA',true,0,questions);
 perform set_config('request.jwt.claim.sub',t::text,true);
 assert (select l.questions from public.list_checklist_rooms() l where l.id=room)=questions;
 begin
  perform public.save_checklist_room(null,p,'QA permiso',sys,array[asset.id],null,null,'DIARIA',false,0,questions);
  raise exception 'technician could write';
 exception when insufficient_privilege then null; end;
 perform set_config('request.jwt.claim.sub',a::text,true);
 perform public.save_checklist_room(room,p,'QA '||submission,sys,array[asset.id],null,null,'DIARIA',true,1,changed);
 assert (select snapshot->'custom_questions'=questions from public.checklist_room_versions where room_id=room and version=1);
 begin
   perform public.save_checklist_room(room,p,'QA '||submission,sys,array[asset.id],null,null,'DIARIA',true,1,questions);
   raise exception 'accepted stale update';
 exception when raise_exception then if sqlerrm not like 'El cuarto camb%' then raise; end if; end;
 raise notice 'Versions, permissions and library isolation OK';
 perform set_config('request.jwt.claim.sub',t::text,true);
 assert (select l.questions from public.list_checklist_rooms() l where l.id=room)=changed;
 photo:='checklists/'||to_char(d,'YYYY/MM/DD')||'/users/'||t||'/equipos/'||asset.id||'/general/'||submission||'_0.jpg';
 insert into storage.objects(bucket_id,name) values ('maintenance',photo);
 payload:=jsonb_build_object('client_submission_id',submission,'user_created',t,'room_id',room,'room_version',1,'submitted_at',now(),'period_start',d,'equipo_id',asset.id,
 'respuestas_json',jsonb_build_object('verification',jsonb_build_object('qrEquipmentId',asset.id,'qrCode',asset.codigo,'qrScannedAt',now()),'respuestas',
 jsonb_build_array(jsonb_build_object('pregunta_id',questions->0->>'id','pregunta',questions->0->>'text','ponderado',1,'status_ok',true,'fotos','[]'::jsonb,'observacion',null))),
 'evidencia_general_fotos',jsonb_build_array(jsonb_build_object('bucket','maintenance','path',photo)));
 perform public.submit_checklist_room(payload);
 assert (select outdated from public.checklist_room_visits where client_submission_id=submission);
 raise notice 'Offline response verified with original questions';
 submission:=gen_random_uuid();
 photo:='checklists/'||to_char(d,'YYYY/MM/DD')||'/users/'||t||'/equipos/'||asset.id||'/general/'||submission||'_0.jpg';
 insert into storage.objects(bucket_id,name) values ('maintenance',photo);
 payload:=payload||jsonb_build_object('room_version',2,'client_submission_id',submission,
   'evidencia_general_fotos',jsonb_build_array(jsonb_build_object('bucket','maintenance','path',photo)));
 begin
   perform public.submit_checklist_room(payload);
   raise exception 'accepted old text in current version';
 exception when raise_exception then if sqlerrm not like 'Revisa las preguntas%' then raise; end if; end;
 payload:=jsonb_set(payload,'{respuestas_json,respuestas,0,pregunta}',changed->0->'text');
 perform public.submit_checklist_room(payload);
 perform public.submit_checklist_room(payload);
 assert (select count(*)=1 from public.checklist_room_visits where room_id=room and not outdated and not duplicate);
 raise notice 'Current answers and retries OK';
end $qa$;
rollback;
