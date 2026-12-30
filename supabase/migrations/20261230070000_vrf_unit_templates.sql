-- Una serie de versiones por inmueble y clase de unidad. No crea tipos de
-- inventario ni programaciones adicionales.
create table public.checklist_vrf_templates (
 property_id uuid not null references public.properties(id),
 equipamento_id uuid not null references public.equipamentos(id),
 kind text not null check (kind in ('condensador','evaporador_interior')),
 version integer not null check (version > 0),
 questions jsonb not null check (jsonb_array_length(questions)>0),
 created_at timestamptz not null default now(),
 created_by uuid default auth.uid(),
 primary key(property_id,equipamento_id,kind,version)
);
alter table public.checklist_vrf_templates enable row level security;
revoke all on public.checklist_vrf_templates from public,anon,authenticated;
grant select on public.checklist_vrf_templates to authenticated;
create policy vrf_template_read on public.checklist_vrf_templates for select to authenticated
 using (public.can_read_property(property_id) and public.get_user_role() in ('SUPERADMIN','SUPERVISOR','AUDITOR')
 and public.gema_web_session_is_active(auth.uid(),auth.jwt()->>'session_id'));

-- Conservar identificadores para que las excepciones sigan apuntando a la misma pregunta.
insert into public.checklist_vrf_templates(property_id,equipamento_id,kind,version,questions)
select t.property_id,t.equipamento_id,k.kind,1,t.questions
from public.current_checklist_property_templates t
join public.equipamentos e on e.id=t.equipamento_id and e.abreviatura='VRF'
cross join (values('condensador'),('evaporador_interior')) k(kind)
where jsonb_array_length(t.questions)>0;

create view public.current_checklist_vrf_templates with (security_invoker=true) as
 select distinct on(property_id,equipamento_id,kind) property_id,equipamento_id,kind,version,questions
 from public.checklist_vrf_templates order by property_id,equipamento_id,kind,version desc;
revoke all on public.current_checklist_vrf_templates from public,anon,authenticated;
grant select on public.current_checklist_vrf_templates to authenticated;

create function public.publish_vrf_template(p uuid,k text,expected integer,items jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare typ uuid; current_version integer; missing text;
begin
 if public.get_user_role() is distinct from 'SUPERADMIN'
   or not coalesce(public.can_read_property(p),false)
   or not coalesce(public.gema_web_session_is_active(auth.uid(),auth.jwt()->>'session_id'),false)
   or not exists(select from auth.users where id=auth.uid() and deleted_at is null and (banned_until is null or banned_until<=now()))
   or not exists(select from public.properties where id=p and is_active)
 then raise insufficient_privilege; end if;
 if k is null or k not in ('condensador','evaporador_interior') or jsonb_typeof(items) is distinct from 'array'
 then raise invalid_parameter_value; end if;
 if jsonb_array_length(items) not between 1 and 500 or length(items::text)>1000000 or exists (
   select from jsonb_array_elements(items) q where jsonb_typeof(q->'text') is distinct from 'string'
    or length(trim(q->>'text')) not between 1 and 1000 or (q->>'id') is null
    or (q->>'id')::uuid::text <> q->>'id'
    or jsonb_typeof(q->'weight') is distinct from 'number'
    or (q->>'weight')::numeric<=0 or round((q->>'weight')::numeric,4)<>(q->>'weight')::numeric
 ) or (select count(distinct q->>'id')<>count(*) or sum((q->>'weight')::numeric)<>1 from jsonb_array_elements(items) q)
 then raise exception 'Revisa las preguntas y distribuye el 100 %% del peso.' using errcode='P0015'; end if;
 select id into strict typ from public.equipamentos where abreviatura='VRF';
 perform pg_advisory_xact_lock(hashtextextended('vrf:'||p::text,0));
 select coalesce(max(version),0) into current_version from public.checklist_vrf_templates
 where property_id=p and equipamento_id=typ and kind=k;
 if current_version is distinct from expected then raise exception 'La plantilla cambió. Vuelve a abrirla.' using errcode='23505'; end if;
 -- Serializar la publicación con los cambios de excepciones de la misma clase.
 perform 1 from public.equipos e where e.id_property=p and e.id_equipamento=typ and e.equipment_detail->>'tipo'=k
 order by e.id for update;
 select coalesce(e.codigo,e.id::text) into missing from public.equipos e
 where e.id_property=p and e.id_equipamento=typ and e.equipment_detail->>'tipo'=k
 and e.estatus is distinct from 'INACTIVO' and cardinality(e.checklist_excluded_question_ids)>0
 and not exists(select from jsonb_array_elements(items) q where not ((q->>'id')::uuid=any(e.checklist_excluded_question_ids)))
 order by e.id limit 1;
 if found then raise exception 'El activo % quedaría sin preguntas. Revisa sus excepciones.',missing using errcode='P0015'; end if;
 insert into public.checklist_vrf_templates(property_id,equipamento_id,kind,version,questions)
 values(p,typ,k,current_version+1,items);
 return current_version+1;
end $$;
revoke all on function public.publish_vrf_template(uuid,text,integer,jsonb) from public,anon;
grant execute on function public.publish_vrf_template(uuid,text,integer,jsonb) to authenticated;

create or replace function public.set_checklist_asset_question(
  asset_id uuid, question_id uuid, applies boolean
) returns uuid[]
language plpgsql security invoker set search_path = '' as $$
declare
  asset public.equipos;
  published jsonb;
begin
  if public.get_user_role() is distinct from 'SUPERADMIN' then
    raise insufficient_privilege;
  end if;
  if question_id is null or applies is null then raise invalid_parameter_value; end if;
  select * into strict asset from public.equipos where id = asset_id for update;

  if applies then
    asset.checklist_excluded_question_ids := array_remove(asset.checklist_excluded_question_ids, question_id);
  elsif not (question_id = any(asset.checklist_excluded_question_ids)) then
    select t.questions into published from public.current_checklist_vrf_templates t
    where t.property_id=asset.id_property and t.equipamento_id=asset.id_equipamento and t.kind=asset.equipment_detail->>'tipo';
   if published is null then
    select t.questions into published from public.current_checklist_property_templates t
      where t.property_id = asset.id_property and t.equipamento_id = asset.id_equipamento;
   end if;
    if published is not null then
      if not exists (select 1 from jsonb_array_elements(published) q where (q->>'id')::uuid = question_id) then
        raise exception 'La pregunta ya no pertenece a este checklist';
      end if;
    elsif not exists (select 1 from public.preguntas_equipamento q
      where q.id = question_id and q.equipamento_id = asset.id_equipamento and q.activa) then
      raise exception 'La pregunta ya no pertenece a este checklist';
    end if;
    asset.checklist_excluded_question_ids := array_append(asset.checklist_excluded_question_ids, question_id);
  end if;
  update public.equipos set checklist_excluded_question_ids = asset.checklist_excluded_question_ids
    where id = asset_id and checklist_excluded_question_ids is distinct from asset.checklist_excluded_question_ids;
  return asset.checklist_excluded_question_ids;
end;
$$;

create or replace function public.require_checklist_question() returns trigger
language plpgsql set search_path='' as $$
declare template jsonb;
begin
 if tg_op='UPDATE' and new.checklist_excluded_question_ids <@ old.checklist_excluded_question_ids then return new; end if;
 select t.questions into template from public.current_checklist_vrf_templates t
    where t.property_id=new.id_property and t.equipamento_id=new.id_equipamento and t.kind=new.equipment_detail->>'tipo';
   if template is null then
    select t.questions into template from public.current_checklist_property_templates t
   where t.property_id=new.id_property and t.equipamento_id=new.id_equipamento;
   end if;
 if template is not null then
   if exists(select from jsonb_array_elements(template) q
     where not ((q->>'id')::uuid=any(new.checklist_excluded_question_ids))) then return new; end if;
 elsif exists(select from public.preguntas_equipamento q
   where q.equipamento_id=new.id_equipamento and q.activa and not(q.id=any(new.checklist_excluded_question_ids))) then
   return new;
 end if;
 raise exception 'Debe quedar al menos una pregunta aplicable.';
end $$;

-- El contrato web conserva su restricción de solo lectura y configuración.
create or replace function gema_internal.gema_vrf_checklist(p uuid,n integer,cmd jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_actor uuid:=auth.uid(); role_name text:=public.get_user_role()::text;
 stamp timestamptz:=statement_timestamp(); today date:=(stamp at time zone 'America/Lima')::date;
 g gema_internal.vrf_groups; typ uuid; building text; rule record; schedule public.checklist_schedules;
 act text:=coalesce(cmd->>'action','read'); qs jsonb; templates jsonb; members jsonb; signature_key text;
 answers jsonb:=cmd->'answers'; batch uuid:=gen_random_uuid(); lead_response uuid:=gen_random_uuid();
 item jsonb; body jsonb; note text; state text; lines jsonb; total numeric; earned numeric; bad integer;
 down boolean; score numeric:=0; records jsonb:='[]'; response uuid; done integer:=0;
 hist jsonb; started timestamptz; draft jsonb; reason text; f text; start_t time; end_t time; choice uuid;
begin
 if coalesce(role_name,'') not in ('SUPERADMIN','SUPERVISOR','AUDITOR') or not public.can_read_property(p)
 or not public.gema_web_session_is_active(v_actor,auth.jwt()->>'session_id')
 or not exists(select from auth.users where id=v_actor and deleted_at is null and (banned_until is null or banned_until<=now()))
 or (act<>'read' and role_name='AUDITOR') then raise insufficient_privilege; end if;
 select name into strict building from public.properties where id=p and is_active;
 select id into strict typ from public.equipamentos where abreviatura='VRF';
 if act<>'read' then
  perform pg_advisory_xact_lock(hashtextextended('vrf:'||p::text,0));
  perform 1 from public.equipos e join gema_internal.vrf_links l on l.asset=e.id where l.site=p and l.num=n order by e.id for share of e;
 end if;
 if act='principal' then
  choice:=(cmd->>'id')::uuid;
  if role_name<>'SUPERADMIN' or not exists(select from gema_internal.vrf_links l join public.equipos e on e.id=l.asset
   where l.site=p and l.num=n and e.id=choice and e.equipment_detail->>'tipo'='condensador') then raise exception 'Selecciona un condensador del sistema.'; end if;
  update gema_internal.vrf_systems set principal=choice where site=p and num=n;
  insert into gema_internal.vrf_events(site,num,asset,actor,description) select p,n,id,v_actor,'Condensador principal · '||codigo from public.equipos where id=choice;
 end if;
 select * into g from gema_internal.vrf_groups where site=p and num=n;
 if not found then raise exception 'Añade unidades al sistema.'; end if;
 if act in ('schedule','inherit') then
  if role_name<>'SUPERADMIN' or g.lead_id is null then raise insufficient_privilege;end if;
  select * into schedule from public.checklist_schedules where property_id=p and equipamento_id=typ for update;
  if act='inherit' then
   if schedule.id is null then raise exception 'Falta una programación del inmueble.';end if;
   perform public.save_checklist_schedule_override(schedule.id,g.lead_id);
  else
   f:=cmd->>'frequency';start_t:=(cmd->>'start')::time; end_t:=(cmd->>'end')::time;
   if f not in ('DIARIA','INTERDIARIA','SEMANAL','QUINCENAL','MENSUAL') or f is null or start_t is null or end_t is null or start_t>=end_t then raise exception 'Revisa la frecuencia y el horario.';end if;
   if schedule.id is null then
    insert into public.checklist_schedules(property_id,equipamento_id,frequency,occurrences_per_day,window_start,window_end,timezone,start_date,is_active,created_by,updated_by,execution_range_days)
     values(p,typ,f,1,start_t,end_t,'America/Lima',today,true,v_actor,v_actor,public.checklist_override_span(f));
   else
    if not schedule.is_active then raise exception 'Activa la programación en el inmueble.'; end if;
    perform public.save_checklist_schedule_override(schedule.id,g.lead_id,f,start_t,end_t);
   end if;
  end if;
 end if;
 select * into schedule from public.checklist_schedules where property_id=p and equipamento_id=typ;
 select questions into qs from public.current_checklist_property_templates where property_id=p and equipamento_id=typ;
 if qs is null then
  select jsonb_agg(jsonb_build_object('id',id,'text',pregunta,'weight',coalesce(ponderado,1)) order by orden) into qs
  from public.preguntas_equipamento where equipamento_id=typ and activa;
 end if;
 select jsonb_object_agg(k.kind,jsonb_build_object('version',coalesce(t.version,0),
   'questions',coalesce(t.questions,qs,'[]'::jsonb))) into templates
 from (values ('condensador'),('evaporador_interior')) k(kind)
 left join public.current_checklist_vrf_templates t on t.property_id=p and t.equipamento_id=typ and t.kind=k.kind;
 select jsonb_agg(jsonb_build_object('id',e.id,'code',e.codigo,'ordinal',vn.ordinal,'place',e.ubicacion,'out',e.equipment_detail->>'tipo'='condensador',
 'questions',coalesce((select jsonb_agg(q order by ord) from jsonb_array_elements(templates->(e.equipment_detail->>'tipo')->'questions') with ordinality a(q,ord)
  where not ((q->>'id')::uuid=any(e.checklist_excluded_question_ids))),'[]'::jsonb)) order by (e.id=g.lead_id) desc,e.codigo)
 into members from gema_internal.vrf_links l join public.equipos e on e.id=l.asset
 left join gema_internal.vrf_numbers vn on vn.site=l.site and vn.asset=l.asset and vn.kind=e.equipment_detail->>'tipo' where l.site=p and l.num=n;
 if act in ('inherit','schedule','principal') then stamp:=clock_timestamp(); end if;
 select * into rule from public.validate_checklist_schedule(p,typ,stamp,g.lead_id);
 select count(*) into done from gema_internal.vrf_runs where system_id=g.checklist_id and vrf_runs.schedule=rule.schedule_id
 and frequency=rule.frequency and period_start=rule.period_start;
 reason:=case when g.lead_id is null then
   case when not exists(select from jsonb_array_elements(members) m where (m->>'out')::boolean)
     then 'Falta vincular un condensador.'
   when not exists(select from jsonb_array_elements(members) m where not (m->>'out')::boolean)
     then 'Falta vincular un evaporador.'
   else 'Falta definir el condensador principal.' end
 when not rule.has_schedule then 'Sin programación activa'
 when rule.period_start is null then rule.reason
 when done>=rule.occurrences_per_day then 'Periodo completado'
 when not rule.allowed and rule.current_count<rule.occurrences_per_day then rule.reason
 when exists(select from jsonb_array_elements(members) m where jsonb_array_length(m->'questions')=0) then 'Faltan preguntas aplicables. Revisa la plantilla del inmueble.' end;
 signature_key:=md5(jsonb_build_array(g.checklist_id,g.lead_id,rule.schedule_id,rule.frequency,rule.period_start,rule.window_start,rule.window_end,done,members)::text);
 if act in ('draft','submit') then
  if reason is not null then raise exception '%',reason;end if;
  if cmd->>'version' is distinct from signature_key then raise exception 'Cambió el sistema o el periodo. Vuelve a abrir el checklist.';end if;
  if jsonb_typeof(answers) is distinct from 'object' or length(answers::text)>1000000
    or exists(select from jsonb_each(answers) a where jsonb_typeof(a.value)<>'object'
     or not exists(select from jsonb_array_elements(members) m where m->>'id'=a.key)) then raise exception 'Respuestas inválidas.';end if;
  if act='draft' then
   insert into gema_internal.vrf_drafts values(g.checklist_id,v_actor,signature_key,answers,stamp)
    on conflict(system_id,actor) do update set signature=excluded.signature,answers=excluded.answers,saved=case when vrf_drafts.signature=excluded.signature then vrf_drafts.saved else excluded.saved end;
   return jsonb_build_object('saved',true);
  end if;
  select saved into started from gema_internal.vrf_drafts where system_id=g.checklist_id and actor=v_actor and signature=signature_key;
  down:=coalesce(answers->g.lead_id::text->>'status'='inoperativo',false);
  for item in select value from jsonb_array_elements(members) loop
   body:=answers->(item->>'id'); state:=body->>'status'; note:=nullif(trim(body->>'note'),'');
   if state is null or state not in ('operativo','stand_by','inoperativo') or (state='inoperativo' and note is null) then raise exception 'Completa el estado y motivo de %.',item->>'code';end if;
   lines:='[]';total:=0;earned:=0;bad:=0;
   if state='operativo' then
    if exists(select from jsonb_array_elements(item->'questions') q where jsonb_typeof(body->'items'->(q->>'id')->'ok') is distinct from 'boolean'
     or ((body->'items'->(q->>'id')->>'ok')='false' and coalesce(trim(body->'items'->(q->>'id')->>'note'),'')='')) then raise exception 'Completa las preguntas y observaciones de %.',item->>'code';end if;
    select jsonb_agg(jsonb_build_object('pregunta_id',q->>'id','pregunta',q->>'text','ponderado',w,'orden',ord,'status_ok',ok,
     'observacion',case when not ok then a->>'note' end,'fotos','[]'::jsonb,'weight_unit','fraction') order by ord),
     sum(w),coalesce(sum(w) filter(where ok),0),count(*) filter(where not ok)
    into lines,total,earned,bad from jsonb_array_elements(item->'questions') with ordinality t(q,ord)
    cross join lateral (select body->'items'->(q->>'id') a) z
    cross join lateral (select (a->>'ok')::boolean ok,coalesce((q->>'weight')::numeric,1) w) b;
    if total<=0 then raise exception 'Revisa los pesos de la plantilla.';end if;
   end if;
   response:=case when (item->>'id')::uuid=g.lead_id then lead_response else gen_random_uuid() end;
   score:=score+case when down or state='inoperativo' then 0 when state='stand_by' then 100 else earned*100/total end;
   records:=records||jsonb_build_array(jsonb_build_object('id',response,'asset',item->>'id','ordinal',item->'ordinal','code',item->>'code','out',item->'out','principal',item->>'id'=g.lead_id::text,'status',state,'bad',bad,
    'percent',case when state='inoperativo' then 0 when state='stand_by' then 100 else round(earned*100/total,2) end));
   insert into public.checklist_response(id,user_created,equipamento_id,equipamento_nombre,equipo_id,equipo_codigo,equipo_ubicacion,building_name,
    frequency,period_start,period_end,respuestas_json,total_questions,total_ok,total_observed,form_started_at,submitted_at,checklist_schedule_id)
   values(response,v_actor,typ,'Sistemas VRV/VRF',(item->>'id')::uuid,item->>'code',item->>'place',building,
    rule.frequency,rule.period_start,rule.period_end,jsonb_build_object('version',1,'sync_batch_id',batch,
    'vrf',jsonb_build_object('system',g.checklist_id,'name',g.name,'principal',g.lead_id,'principal_down',down,'ordinal',item->'ordinal','number',g.num,'template_version',templates->(case when (item->>'out')::boolean then 'condensador' else 'evaporador_interior' end)->'version'),
    'resumen',jsonb_build_object('total_ok',jsonb_array_length(lines)-bad,'total_fotos',0,'total_preguntas',jsonb_array_length(lines),
    'total_observadas',bad,'ponderado_total',total,'puntaje_obtenido',earned,'estado_operatividad',state,'comentario_operatividad',note),
    'respuestas',lines),jsonb_array_length(lines),jsonb_array_length(lines)-bad,bad,coalesce(started,stamp),stamp,rule.schedule_id);
  end loop;
  insert into gema_internal.vrf_runs values(batch,g.checklist_id,lead_response,v_actor,stamp,rule.schedule_id,rule.frequency,rule.period_start,done+1,round(score/jsonb_array_length(members),2),records);
  delete from gema_internal.vrf_drafts where system_id=g.checklist_id;
  return jsonb_build_object('saved',true);
 end if;
 select answers_d.answers into draft from gema_internal.vrf_drafts answers_d where system_id=g.checklist_id and answers_d.actor=auth.uid() and signature=signature_key;
 select jsonb_agg(to_jsonb(h) order by h.submitted desc) into hist from (
  select id,submitted,frequency,period_start,seq,vrf_runs.score,units from gema_internal.vrf_runs where system_id=g.checklist_id order by submitted desc limit 30
 ) h;
 return jsonb_build_object('templates',templates,'typeId',typ,'building',building,'hasTemplate',exists(select from public.current_checklist_property_templates where property_id=p and equipamento_id=typ),'principal',g.lead_id,'members',members,'version',signature_key,'answers',coalesce(draft,'{}'),
 'reason',reason,'done',done,'rule',case when g.lead_id is null then
   jsonb_build_object('allowed',false,'has_schedule',false,'reason',reason)
   else to_jsonb(rule) end,'base',schedule.id,'history',coalesce(hist,'[]'),
 'override',g.lead_id is not null and schedule.id is not null and exists(select from public.checklist_overrides_on(today,stamp,schedule.id,g.lead_id) o where o.frequency is not null or o.window_start is not null or o.work_days is not null));
end $$;
notify pgrst, 'reload schema';
