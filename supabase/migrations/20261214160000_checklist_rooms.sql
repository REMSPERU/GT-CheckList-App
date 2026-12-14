-- One room can contain several categories in the same system. Equipment stays
-- in inventory and keeps its own schedule, checklist and QR.
create table public.checklist_rooms (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id),
  name text not null check (length(btrim(name)) between 1 and 100),
  system_id uuid not null references public.sistemas(id),
  asset_ids uuid[] not null check (cardinality(asset_ids)>0),
  source_key text not null,
  edition date not null,
  frequency text not null check (frequency in ('DIARIA','SEMANAL','MENSUAL')),
  active boolean not null default false,
  version integer not null default 1,
  foreign key (source_key,edition) references public.checklist_template_library(source_key,edition)
);
create unique index room_name_per_property on public.checklist_rooms(property_id,lower(btrim(name)));
create index room_assets on public.checklist_rooms using gin(asset_ids);
alter table public.checklist_rooms enable row level security;
revoke all on public.checklist_rooms from public, anon, authenticated;
grant select on public.checklist_rooms to authenticated;
create policy manage_rooms on public.checklist_rooms for select to authenticated
  using (public.get_user_role()='SUPERADMIN');

-- An offline submission must be checked against the group the technician downloaded.
-- Revisions are internal. A previous assignment cannot grant access to a new property.
create table public.checklist_room_versions (
  room_id uuid not null references public.checklist_rooms(id),
  version integer not null,
  snapshot jsonb not null,
  primary key(room_id,version)
);
alter table public.checklist_room_versions enable row level security;
revoke all on public.checklist_room_versions from public, anon, authenticated;
create function public.archive_checklist_room() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.checklist_room_versions values(old.id,old.version,to_jsonb(old));
  return new;
end $$;
revoke all on function public.archive_checklist_room() from public, anon, authenticated;
create trigger archive_checklist_room before update of version on public.checklist_rooms
 for each row when (old.version<>new.version) execute function public.archive_checklist_room();

create table public.checklist_room_visits (
  client_submission_id uuid primary key,
  room_id uuid not null references public.checklist_rooms(id),
  room_name text not null,
  room_version integer not null,
  period_start date not null,
  submitted_at timestamptz not null,
  author_id uuid not null references public.users(id),
  asset_id uuid not null references public.equipos(id),
  asset_code text not null,
  answers jsonb not null,
  photos jsonb not null,
  outdated boolean not null,
  duplicate boolean not null
);
-- Keep the second technician's evidence for review without counting it twice.
create unique index room_once_per_period on public.checklist_room_visits(room_id,period_start) where not duplicate and not outdated;
create index room_visits_history on public.checklist_room_visits(room_id,submitted_at desc,client_submission_id);
alter table public.checklist_room_visits enable row level security;
revoke all on public.checklist_room_visits from public, anon, authenticated;
grant select on public.checklist_room_visits to authenticated;
create policy review_room_visits on public.checklist_room_visits for select to authenticated
  using (public.get_user_role()='SUPERADMIN');
create trigger gema_sync_revision after insert or update or delete on public.checklist_rooms
  for each statement execute function public.invalidate_gema_sync_revision('checklist');
create trigger gema_sync_revision after insert or delete on public.checklist_room_visits
  for each statement execute function public.invalidate_gema_sync_revision('checklist');

-- Catalog mirrored by the editor. Compatibility is enforced here even for direct calls.
create view public.checklist_room_templates with (security_invoker=true) as
 select l.source_key,l.edition,l.title,l.questions,s.id system_id,s.nombre system_name
 from public.checklist_template_library l cross join public.sistemas s
 where case l.source_key
   when '01-2' then s.nombre ~* 'climatiz|hvac'
   when '02-2' then s.nombre ~* 'climatiz|hvac'
   when '15-2' then s.nombre ~* 'elevaci|ascensor'
   when '14-1' then s.nombre ~* 'sanitari|bombeo|agua'
   when '22-1' then s.nombre ~* 'el[eé]ctric|subestaci'
   else false end;
grant select on public.checklist_room_templates to authenticated;

create function public.save_checklist_room(
 p_id uuid,p_property uuid,p_name text,p_system uuid,p_assets uuid[],
 p_source text,p_edition date,p_frequency text,p_active boolean,p_version integer
) returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid;
begin
 if public.get_user_role() is distinct from 'SUPERADMIN' then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended('rooms:'||p_property::text,0));
 -- Allow a group to be turned off even after its last asset has left inventory.
 if p_id is not null then
   select id into saved from public.checklist_rooms
    where id=p_id and property_id=p_property and version=p_version
      and (name,system_id,source_key,edition,frequency)=(btrim(p_name),p_system,p_source,p_edition,p_frequency)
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
 if not exists(select from public.checklist_room_templates where source_key=p_source and edition=p_edition and system_id=p_system)
 then raise exception 'Plantilla incompatible con el sistema.'; end if;
 if coalesce(cardinality(p_assets),0)=0 or cardinality(p_assets)<>(
   select count(*) from public.equipos e join public.equipamentos t on e.id_equipamento=t.id
   where e.id=any(p_assets) and e.id_property=p_property and t.id_sistema=p_system
     and e.estatus is distinct from 'INACTIVO' and e.checklist_parent_id is null and nullif(btrim(e.codigo),'') is not null
 ) then raise exception 'Revisa los activos del inmueble y sistema seleccionados.'; end if;
 if p_active and exists(select from public.checklist_rooms where property_id=p_property and active
     and id is distinct from p_id and asset_ids && p_assets)
 then raise exception 'Un activo ya pertenece a otro entorno activo.'; end if;
 if p_id is null then
   insert into public.checklist_rooms(property_id,name,system_id,asset_ids,source_key,edition,frequency,active)
   values(p_property,btrim(p_name),p_system,p_assets,p_source,p_edition,p_frequency,p_active) returning id into saved;
 else
   update public.checklist_rooms set name=btrim(p_name),system_id=p_system,asset_ids=p_assets,
     source_key=p_source,edition=p_edition,frequency=p_frequency,active=p_active,version=version+1
   where id=p_id and property_id=p_property and version=p_version returning id into saved;
   if not found then raise exception 'El entorno cambió. Vuelve a cargarlo.'; end if;
 end if;
 return saved;
end $$;

-- Only return the information needed offline, without other users' answers or photos.
create function public.list_checklist_rooms()
returns table(id uuid,property_id uuid,name text,asset_ids uuid[],frequency text,version integer,questions jsonb,completed date)
language sql stable security definer set search_path='' as $$
 select r.id,r.property_id,r.name,r.asset_ids,r.frequency,r.version,l.questions,
    (select max(v.period_start) from public.checklist_room_visits v where v.room_id=r.id and not v.duplicate and not v.outdated)
 from public.checklist_rooms r join public.checklist_template_library l using(source_key,edition)
 where r.active and exists(select from public.properties p where p.id=r.property_id and p.is_active)
   and public.get_user_role() = 'TECNICO' and public.has_audit_property_assignment(r.property_id)
$$;

create function public.submit_checklist_room(p_payload jsonb)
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
   raise exception 'La configuración del entorno cambió.' using errcode='P0014';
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
   and (room.source_key,room.edition,room.frequency,room.system_id)
   =(live.source_key,live.edition,live.frequency,live.system_id)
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
 then raise exception 'Período de entorno incorrecto.'; end if;
 select l.questions into strict questions from public.checklist_template_library l
   where l.source_key=room.source_key and l.edition=room.edition;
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
       or jsonb_typeof(a->'pregunta_id')<>'string') then raise exception 'Revisa las respuestas del entorno.'; end if;
 if coalesce(jsonb_array_length(photos),0)=0 or jsonb_array_length(answers) is distinct from jsonb_array_length(questions)
 or exists(select from jsonb_array_elements(questions) q where not exists(
    select from jsonb_array_elements(answers) a where jsonb_typeof(a->'fotos')='array' and a->>'pregunta_id'=q->>'id' and a->>'pregunta'=q->>'text'
      and a->'ponderado'=q->'weight' and (a->'status_ok'='true'::jsonb or (a->'status_ok'='false'::jsonb
        and length(btrim(a->>'observacion'))>0 and jsonb_array_length(a->'fotos')>0))
 )) then raise exception 'Revisa las preguntas y evidencias del entorno.'; end if;
 insert into public.checklist_room_visits(client_submission_id,room_id,room_name,room_version,period_start,
  submitted_at,author_id,asset_id,asset_code,answers,photos,outdated,duplicate)
 values(submission,room.id,room.name,room.version,start_day,submitted,auth.uid(),asset.id,asset.codigo,answers,photos,outdated,
    exists(select from public.checklist_room_visits v where v.room_id=room.id and v.period_start=start_day and not v.duplicate and not v.outdated));
end $$;
revoke all on function public.save_checklist_room(uuid,uuid,text,uuid,uuid[],text,date,text,boolean,integer),
 public.list_checklist_rooms(),public.submit_checklist_room(jsonb) from public,anon;
grant execute on function public.save_checklist_room(uuid,uuid,text,uuid,uuid[],text,date,text,boolean,integer),
 public.list_checklist_rooms(),public.submit_checklist_room(jsonb) to authenticated;
