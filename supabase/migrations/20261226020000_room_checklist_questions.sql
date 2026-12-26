-- Keep library editions immutable. Room-specific questions travel with the
-- existing version snapshot, including on offline submissions.
alter table public.checklist_rooms
  alter column source_key drop not null,
  alter column edition drop not null,
  add column custom_questions jsonb,
  add constraint room_question_source check (
    (source_key is null)=(edition is null)
    and (source_key is not null or custom_questions is not null)
    and (custom_questions is null or public.valid_checklist_template_questions(custom_questions))
  );

drop function public.save_checklist_room(uuid,uuid,text,uuid,uuid[],text,date,text,boolean,integer);
create function public.save_checklist_room(
 p_id uuid,p_property uuid,p_name text,p_system uuid,p_assets uuid[],
 p_source text,p_edition date,p_frequency text,p_active boolean,p_version integer,p_questions jsonb default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  saved uuid;
  original public.checklist_rooms;
  reference jsonb;
begin
 if public.get_user_role() is distinct from 'SUPERADMIN' then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended('rooms:'||p_property::text,0));
 if p_id is not null then
   select * into original from public.checklist_rooms
    where id=p_id and property_id=p_property and version=p_version for update;
   if not found then raise exception 'El cuarto cambió. Vuelve a cargarlo.'; end if;
 end if;
 if p_source is not null then
   select questions into reference from public.checklist_room_templates
    where source_key=p_source and edition=p_edition and system_id=p_system;
   if not found then raise exception 'Plantilla incompatible con el sistema.'; end if;
 elsif p_edition is not null then
   raise exception 'Selecciona una plantilla válida.';
 end if;
 -- A previous client only knows about assignments. Preserve the room's own checklist.
 if p_questions is null and (original.source_key,original.edition) is not distinct from (p_source,p_edition) then
   p_questions:=original.custom_questions;
 end if;
 if p_questions is not null and not public.valid_checklist_template_questions(p_questions) then
   raise exception 'Revisa las preguntas y sus pesos. El total debe ser 100 %%.';
 end if;
 if reference is null and p_questions is null then raise exception 'Agrega preguntas al cuarto.'; end if;
 if p_questions=reference then p_questions:=null; end if;
 -- Allow a group to be turned off even after its last asset has left inventory.
 if p_id is not null then
   select id into saved from public.checklist_rooms
    where id=p_id and property_id=p_property and version=p_version
      and (name,system_id,source_key,edition,frequency,custom_questions)
      is not distinct from (btrim(p_name),p_system,p_source,p_edition,p_frequency,p_questions)
      and asset_ids @> p_assets and asset_ids <@ p_assets and cardinality(asset_ids)=cardinality(p_assets)
      and (active=p_active or p_active=false)
    for update;
   if found then
     update public.checklist_rooms set active=false,version=version+1 where id=saved and active and p_active=false;
     return saved;
   end if;
 end if;
 if p_active is true and not exists(select from public.properties p where p.id=p_property and p.is_active)
 then raise exception 'El inmueble está inactivo.'; end if;
 if coalesce(cardinality(p_assets),0)=0 or cardinality(p_assets)<>(
   select count(*) from public.equipos e join public.equipamentos t on e.id_equipamento=t.id
   where e.id=any(p_assets) and e.id_property=p_property and t.id_sistema=p_system
     and e.estatus is distinct from 'INACTIVO' and e.checklist_parent_id is null and nullif(btrim(e.codigo),'') is not null
 ) then raise exception 'Revisa los activos del inmueble y sistema seleccionados.'; end if;
 if p_active and exists(select from public.checklist_rooms where property_id=p_property and active
     and id is distinct from p_id and asset_ids && p_assets)
 then raise exception 'Un activo ya pertenece a otro cuarto activo.'; end if;
 if p_id is null then
   insert into public.checklist_rooms(property_id,name,system_id,asset_ids,source_key,edition,frequency,active,custom_questions)
   values(p_property,btrim(p_name),p_system,p_assets,p_source,p_edition,p_frequency,p_active,p_questions) returning id into saved;
 else
   update public.checklist_rooms set name=btrim(p_name),system_id=p_system,asset_ids=p_assets,
     source_key=p_source,edition=p_edition,custom_questions=p_questions,frequency=p_frequency,active=p_active,version=version+1
   where id=p_id and property_id=p_property and version=p_version returning id into saved;
   if not found then raise exception 'El cuarto cambió. Vuelve a cargarlo.'; end if;
 end if;
 return saved;
end $$;

-- Only return the information needed offline, without other users' answers or photos.
create or replace function public.list_checklist_rooms()
returns table(id uuid,property_id uuid,name text,asset_ids uuid[],frequency text,version integer,questions jsonb,completed date)
language sql stable security definer set search_path='' as $$
 select r.id,r.property_id,r.name,r.asset_ids,r.frequency,r.version,coalesce(r.custom_questions,l.questions),
    (select max(v.period_start) from public.checklist_room_visits v where v.room_id=r.id and not v.duplicate and not v.outdated)
 from public.checklist_rooms r left join public.checklist_template_library l using(source_key,edition)
 where r.active and exists(select from public.properties p where p.id=r.property_id and p.is_active)
   and public.get_user_role() = 'TECNICO' and public.has_audit_property_assignment(r.property_id)
$$;

create or replace function public.submit_checklist_room(p_payload jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
 room public.checklist_rooms;
 live public.checklist_rooms;
 outdated boolean := false;
 asset public.equipos;
 label public.equipos;
 submission uuid := (p_payload->>'client_submission_id')::uuid;
 submitted timestamptz := (p_payload->>'submitted_at')::timestamptz;
 start_day date;
 answers jsonb := p_payload#>'{respuestas_json,respuestas}';
 photos jsonb := p_payload->'evidencia_general_fotos';
 proof jsonb := p_payload#>'{respuestas_json,verification}';
 questions jsonb;
begin
 if public.get_user_role() is distinct from 'TECNICO' or auth.uid() is distinct from (p_payload->>'user_created')::uuid
 then raise insufficient_privilege; end if;
 select * into strict live from public.checklist_rooms where id=(p_payload->>'room_id')::uuid for update;
 room := live;
 if public.has_audit_property_assignment(room.property_id) is not true then raise insufficient_privilege; end if;
 if exists(select from public.checklist_room_visits where client_submission_id=submission and author_id=auth.uid()) then return; end if;
 if live.version is distinct from (p_payload->>'room_version')::int then
   select s.* into room from public.checklist_room_versions v,
     lateral jsonb_populate_record(null::public.checklist_rooms,v.snapshot) s
    where v.room_id=live.id and v.version=(p_payload->>'room_version')::int;
   outdated := true;
 end if;
 if room.active is not true or room.property_id is distinct from live.property_id
    or not exists(select from public.properties p where p.id=room.property_id and p.is_active) then
   raise exception 'La configuración del cuarto cambió.' using errcode='P0014';
 end if;
 select e.* into strict asset from public.equipos e
 join public.equipos root on root.id=coalesce(e.checklist_parent_id,e.id) and root.id_property=e.id_property
 join public.equipamentos t on t.id=root.id_equipamento
 where e.id=(p_payload->>'equipo_id')::uuid and root.id=any(room.asset_ids) and e.id_property=room.property_id
   and t.id_sistema=room.system_id and e.estatus is distinct from 'INACTIVO' and root.estatus is distinct from 'INACTIVO'
   and (outdated or exists(select from public.checklist_schedules cs where cs.property_id=e.id_property
     and cs.equipamento_id=e.id_equipamento and cs.is_active));
 if outdated and live.active and exists(select from public.checklist_schedules cs
   where cs.property_id=asset.id_property and cs.equipamento_id=asset.id_equipamento and cs.is_active)
   and (room.source_key,room.edition,room.frequency,room.system_id,room.custom_questions)
   is not distinct from (live.source_key,live.edition,live.frequency,live.system_id,live.custom_questions)
   and coalesce(asset.checklist_parent_id,asset.id)=any(live.asset_ids) then
   outdated := false;
 end if;
 select e.* into label from public.equipos e
 where e.id=(proof->>'qrEquipmentId')::uuid and e.id in (asset.id,asset.checklist_parent_id)
 and nullif(btrim(e.codigo),'')=proof->>'qrCode';
 if not found or nullif(proof->>'qrScannedAt','') is null or (proof->>'qrScannedAt')::timestamptz > submitted
 then raise insufficient_privilege; end if;
 start_day := date_trunc(case room.frequency when 'DIARIA' then 'day' when 'SEMANAL' then 'week' else 'month' end,
   submitted at time zone 'America/Lima')::date;
 if submitted is null or submitted>now()+interval '15 minutes' or start_day is distinct from (p_payload->>'period_start')::date
 then raise exception 'Período del cuarto incorrecto.'; end if;
 questions:=room.custom_questions;
 if questions is null then
   select l.questions into strict questions from public.checklist_template_library l
    where l.source_key=room.source_key and l.edition=room.edition;
 end if;
 if exists(
   select from (
     select f->>'bucket' bucket, f->>'path' path, 'general' folder from jsonb_array_elements(photos) f
     union all
     select f->>'bucket', f->>'path', 'questions/'||((a->>'pregunta_id')::uuid)::text
     from jsonb_array_elements(answers) a, lateral jsonb_array_elements(a->'fotos') f
   ) files
   where files.bucket is distinct from 'maintenance' or files.path is null or files.folder is null
    or not exists(select from storage.objects o where o.bucket_id='maintenance' and o.name=files.path)
    or files.path !~ ('^checklists/'||to_char(start_day,'YYYY/MM/DD')||'/users/'||auth.uid()||'/equipos/'||asset.id||'/'||
       files.folder||'/'||submission||'_[0-9]+[.](jpg|png|webp)$')
 ) then raise exception 'Evidencia de otra respuesta.'; end if;
 if exists(select from jsonb_array_elements(answers) a
    where jsonb_typeof(a->'observacion') not in ('string','null') or jsonb_typeof(a->'pregunta')<>'string'
       or jsonb_typeof(a->'pregunta_id')<>'string') then raise exception 'Revisa las respuestas del cuarto.'; end if;
 if coalesce(jsonb_array_length(photos),0)=0 or jsonb_array_length(answers) is distinct from jsonb_array_length(questions)
 or exists(select from jsonb_array_elements(questions) q where not exists(
    select from jsonb_array_elements(answers) a where jsonb_typeof(a->'fotos')='array' and a->>'pregunta_id'=q->>'id' and a->>'pregunta'=q->>'text'
      and a->'ponderado'=q->'weight' and (a->'status_ok'='true'::jsonb or (a->'status_ok'='false'::jsonb
        and length(btrim(a->>'observacion'))>0 and jsonb_array_length(a->'fotos')>0))
 )) then raise exception 'Revisa las preguntas y evidencias del cuarto.'; end if;
 insert into public.checklist_room_visits(client_submission_id,room_id,room_name,room_version,period_start,
  submitted_at,author_id,asset_id,asset_code,answers,photos,outdated,duplicate)
 values(submission,room.id,room.name,room.version,start_day,submitted,auth.uid(),asset.id,asset.codigo,answers,photos,outdated,
    exists(select from public.checklist_room_visits v where v.room_id=room.id and v.period_start=start_day and not v.duplicate and not v.outdated));
end $$;
revoke all on function public.save_checklist_room(uuid,uuid,text,uuid,uuid[],text,date,text,boolean,integer,jsonb),
 public.list_checklist_rooms(),public.submit_checklist_room(jsonb) from public,anon;
grant execute on function public.save_checklist_room(uuid,uuid,text,uuid,uuid[],text,date,text,boolean,integer,jsonb),
 public.list_checklist_rooms(),public.submit_checklist_room(jsonb) to authenticated;

notify pgrst, 'reload schema';
