-- A default belongs to an equipment type. Property versions always take precedence.
create or replace function public.checklist_general_templates()
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
   'id', q.id, 'typeId',q.equipamento_id, 'text', q.pregunta,
   'weight',coalesce(q.ponderado,0)/100.0, 'active',q.activa
 ) order by q.equipamento_id, q.orden,q.id),'[]'::jsonb)
 from public.preguntas_equipamento q
 where (select public.get_user_role()::text)='SUPERADMIN'
$$;

create or replace function public.apply_general_templates(p_changes jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare
 changes integer; ids uuid[]; checked integer; r record; catalog jsonb; inventory jsonb;
begin
 if auth.uid() is null or public.get_user_role()::text is distinct from 'SUPERADMIN' then
   raise insufficient_privilege;
 end if;
 changes:=jsonb_array_length(p_changes);
 if coalesce(changes,0)=0 then raise invalid_parameter_value; end if;
 select array_agg(distinct x.type_id) into ids from jsonb_to_recordset(p_changes) x(type_id uuid);
 if cardinality(ids)<>changes then raise invalid_parameter_value; end if;
 perform 1 from public.equipamentos where id=any(ids) order by id for update;
 get diagnostics checked=row_count;
 if checked<>changes then raise invalid_parameter_value; end if;
 perform 1 from public.preguntas_equipamento where equipamento_id=any(ids) order by id for update;
 perform 1 from public.equipos where id_equipamento=any(ids) and cardinality(checklist_excluded_question_ids)>0
   order by id for update;
 catalog:=public.checklist_general_templates();
 select coalesce(jsonb_agg(to_jsonb(t)), '[]') into inventory from public.checklist_schedule_targets(ids) t;
 for r in select * from jsonb_to_recordset(p_changes)
   x(type_id uuid, previous jsonb, questions jsonb, sites jsonb) order by type_id loop
   if r.previous is distinct from (select coalesce(jsonb_agg(q order by i),'[]'::jsonb)
         from jsonb_array_elements(catalog) with ordinality a(q,i)
         where q->>'typeId'=r.type_id::text)
      or r.sites is distinct from (select coalesce(jsonb_agg(t->>'property_id' order by t->>'property_id'),'[]'::jsonb)
         from jsonb_array_elements(inventory) t where t->>'equipamento_id'=r.type_id::text
         and t->>'template'<>'property' and (t->>'assets')::int>0) then
     raise exception 'general_template_changed' using errcode='40001';
   end if;
   if r.questions is null or (r.questions<>'[]'::jsonb and not public.valid_checklist_template_questions(r.questions)) then
     raise invalid_parameter_value;
   end if;
   if r.questions='[]'::jsonb and exists(
     select 1 from public.checklist_schedules s where s.equipamento_id=r.type_id and s.is_active
     and not exists(select 1 from public.current_checklist_property_templates p
       where p.property_id=s.property_id and p.equipamento_id=s.equipamento_id)
   ) then
     raise exception 'Hay programaciones activas que dependen de esta plantilla. Pausa esas programaciones antes de eliminarla.' using errcode='P0015';
   end if;
   if exists(
     select 1 from public.equipos e
       where e.id_equipamento=r.type_id and e.estatus is distinct from 'INACTIVO'
       and cardinality(e.checklist_excluded_question_ids)>0
       and not exists(select 1 from public.current_checklist_property_templates p
          where p.property_id=e.id_property and p.equipamento_id=e.id_equipamento)
       and ((r.questions<>'[]'::jsonb and not exists(select 1 from jsonb_array_elements(r.questions) a
          where not ((a->>'id')::uuid=any(e.checklist_excluded_question_ids))))
        or exists(select 1 from jsonb_array_elements(r.previous) q where (q->>'active')::boolean
          and (q->>'id')::uuid=any(e.checklist_excluded_question_ids)
          and not exists(select 1 from jsonb_array_elements(r.questions) a where a->>'id'=q->>'id')))
   ) then
     raise exception 'Revisa las excepciones por activo antes de retirar estas preguntas.' using errcode='P0015';
   end if;
 end loop;

 -- Retain question IDs and archived questions for responses and reinstatement.
 update public.preguntas_equipamento q set activa=false
 from jsonb_to_recordset(p_changes) x(type_id uuid,questions jsonb)
 where q.equipamento_id=x.type_id and q.activa
   and not exists(select from jsonb_array_elements(x.questions) a where a->>'id'=q.id::text);
 insert into public.preguntas_equipamento as original(id,equipamento_id,pregunta,orden,ponderado,activa)
 select (a->>'id')::uuid, x.type_id,btrim(a->>'text'),i::integer,(a->>'weight')::numeric*100,true
 from jsonb_to_recordset(p_changes) x(type_id uuid,questions jsonb)
 cross join lateral jsonb_array_elements(x.questions) with ordinality elems(a,i)
 on conflict(id) do update set pregunta=excluded.pregunta,orden=excluded.orden,
   ponderado=excluded.ponderado,activa=true
 where original.equipamento_id=excluded.equipamento_id;
 get diagnostics checked=row_count;
 if checked<>(select sum(jsonb_array_length(c->'questions')) from jsonb_array_elements(p_changes)c) then
   raise invalid_parameter_value;
 end if;
 return changes;
end $$;
revoke all on function public.checklist_general_templates(),public.apply_general_templates(jsonb) from public,anon;
grant execute on function public.checklist_general_templates(),public.apply_general_templates(jsonb) to authenticated;
notify pgrst,'reload schema';
