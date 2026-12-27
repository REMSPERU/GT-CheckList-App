-- Only fetch question text for types being edited. Include archived version numbers
-- so that publishing again always appends to the existing history.
create or replace function public.checklist_template_catalog(p_types uuid[])
returns jsonb language sql stable security invoker set search_path='' as $$
 with latest as (
   select distinct on (property_id,equipamento_id) property_id,equipamento_id,
    version,archived_at,questions
   from public.checklist_property_templates
   where equipamento_id=any(p_types)
   order by property_id,equipamento_id,version desc
 ), defaults as (
   select equipamento_id,jsonb_agg(jsonb_build_object(
     'id',id,'text',pregunta,'weight',coalesce(ponderado,0)/100.0) order by orden,id) questions
   from public.preguntas_equipamento where activa and equipamento_id=any(p_types)
   group by equipamento_id
 )
 select coalesce(jsonb_agg(jsonb_build_object(
   'property_id',t.property_id,'equipamento_id',t.equipamento_id,'property_name',t.property_name,
   'version',coalesce(l.version,0),'source',t.template,'general',d.questions is not null,
   'questions',coalesce(case when l.archived_at is null then l.questions end,d.questions,'[]'::jsonb)
 )), '[]'::jsonb) from public.checklist_schedule_targets(p_types) t
 left join latest l using(property_id,equipamento_id)
 left join defaults d using(equipamento_id)
 where (select public.get_user_role()::text)='SUPERADMIN'
$$;

create or replace function public.apply_checklist_template_batch(p_rows jsonb,p_archive boolean default false)
returns integer language plpgsql security invoker set search_path='' as $$
declare
 n integer; expected integer; types uuid[]; r record; current_rows jsonb;
begin
 if auth.uid() is null or public.get_user_role()::text is distinct from 'SUPERADMIN' then
   raise insufficient_privilege;
 end if;
 expected:=jsonb_array_length(p_rows);
 if coalesce(expected,0)=0 or p_archive is null then raise invalid_parameter_value; end if;
 select count(distinct (x.property_id,x.equipamento_id)),array_agg(distinct x.equipamento_id)
 into n,types from jsonb_to_recordset(p_rows) x(property_id uuid,equipamento_id uuid);
 if expected<>n then raise invalid_parameter_value; end if;
 for r in select * from jsonb_to_recordset(p_rows) x(property_id uuid,equipamento_id uuid)
          order by property_id,equipamento_id loop
   perform pg_advisory_xact_lock(hashtextextended('template:'||r.property_id::text||r.equipamento_id::text,0));
 end loop;
 perform 1 from public.equipos e join jsonb_to_recordset(p_rows) x(property_id uuid,equipamento_id uuid)
 on e.id_property=x.property_id and e.id_equipamento=x.equipamento_id order by e.id for update of e;
 current_rows:=public.checklist_template_catalog(types);
 select count(*) into n from jsonb_to_recordset(p_rows) x(property_id uuid,equipamento_id uuid,
   version integer,source text,previous jsonb,questions jsonb)
 join jsonb_to_recordset(current_rows) c(property_id uuid,equipamento_id uuid,version integer,source text,questions jsonb)
 using(property_id,equipamento_id,version,source)
 where c.questions=x.previous and (case when p_archive then c.source='property'
   else x.questions is not null and public.valid_checklist_template_questions(x.questions) end);
 if n<>expected then raise exception 'template_batch_changed' using errcode='40001'; end if;
 if p_archive then
   for r in select * from jsonb_to_recordset(p_rows) x(property_id uuid,equipamento_id uuid,version integer)
            order by property_id,equipamento_id loop
     perform public.archive_checklist_configuration(r.property_id,'template',r.equipamento_id,r.version);
   end loop;
 else
   -- Replacing questions must not silently discard exceptions on individual assets.
   if exists (
     select 1 from jsonb_to_recordset(p_rows) x(property_id uuid,equipamento_id uuid,previous jsonb,questions jsonb)
     join public.equipos e on e.id_property=x.property_id and e.id_equipamento=x.equipamento_id
     cross join lateral jsonb_array_elements(x.previous) q
     where e.estatus is distinct from 'INACTIVO' and (q->>'id')::uuid=any(e.checklist_excluded_question_ids)
     and not exists(select from jsonb_array_elements(x.questions) a where a->>'id'=q->>'id')
   ) then raise exception 'Revisa las excepciones antes de quitar una pregunta excluida por un activo.' using errcode='P0015'; end if;
   insert into public.checklist_property_templates(property_id,equipamento_id,version,questions)
    select property_id,equipamento_id,version+1,questions from jsonb_to_recordset(p_rows)
      x(property_id uuid,equipamento_id uuid,version integer,questions jsonb)
    order by property_id,equipamento_id;
   get diagnostics n=row_count;
   if n<>expected then raise exception 'template_batch_changed' using errcode='40001'; end if;
 end if;
 return n;
end $$;

-- Keep the original rule, reference IDs and exception history before FK actions.
create table if not exists public.checklist_schedule_removals (
 id uuid primary key, removed_at timestamptz not null default now(), removed_by uuid not null default auth.uid(),
 schedule jsonb not null, overrides jsonb not null, response_ids jsonb not null
);
alter table public.checklist_schedule_removals enable row level security;
revoke all on public.checklist_schedule_removals from public,anon,authenticated;

create or replace function public.remove_checklist_schedule_batch(p_rows jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare n integer; expected integer;
begin
 if auth.uid() is null or public.get_user_role()::text is distinct from 'SUPERADMIN' then
   raise insufficient_privilege;
 end if;
 expected:=jsonb_array_length(p_rows);
 if coalesce(expected,0)=0 then raise invalid_parameter_value; end if;
 perform 1 from public.checklist_schedules s join jsonb_to_recordset(p_rows)
   x(id uuid,property_id uuid,equipamento_id uuid,updated_at timestamptz)
   using(id,property_id,equipamento_id,updated_at)
   join public.properties p on p.id=s.property_id and p.is_active
   order by s.id for update of s;
 get diagnostics n=row_count;
 if n<>expected then raise exception 'schedule_batch_changed' using errcode='40001'; end if;
 insert into public.checklist_schedule_removals(id,schedule,overrides,response_ids)
   select s.id,to_jsonb(s),
    coalesce((select jsonb_agg(o) from public.checklist_schedule_overrides o where o.schedule_id=s.id),'[]'),
    coalesce((select jsonb_agg(a.id) from public.checklist_response a where a.checklist_schedule_id=s.id),'[]')
   from public.checklist_schedules s where s.id in(select x.id from jsonb_to_recordset(p_rows) x(id uuid));
 get diagnostics n=row_count;
 if n<>expected then raise invalid_parameter_value; end if;
 delete from public.checklist_schedules s using jsonb_to_recordset(p_rows)
   x(id uuid,property_id uuid,equipamento_id uuid,updated_at timestamptz)
   where (s.id,s.property_id,s.equipamento_id,s.updated_at)=(x.id,x.property_id,x.equipamento_id,x.updated_at);
 get diagnostics n=row_count;
 if n<>expected then raise exception 'schedule_batch_changed' using errcode='40001'; end if;
 return n;
end $$;
revoke all on function public.checklist_template_catalog(uuid[]),public.apply_checklist_template_batch(jsonb,boolean),
 public.remove_checklist_schedule_batch(jsonb) from public,anon;
grant execute on function public.checklist_template_catalog(uuid[]),public.apply_checklist_template_batch(jsonb,boolean),
 public.remove_checklist_schedule_batch(jsonb) to authenticated;
notify pgrst,'reload schema';
