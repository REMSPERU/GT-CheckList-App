-- Block concurrent editors from removing the last applicable question.
create function public.require_checklist_question() returns trigger
language plpgsql set search_path='' as $$
declare template jsonb;
begin
 if tg_op='UPDATE' and new.checklist_excluded_question_ids <@ old.checklist_excluded_question_ids then return new; end if;
 select t.questions into template from public.current_checklist_property_templates t
   where t.property_id=new.id_property and t.equipamento_id=new.id_equipamento;
 if template is not null then
   if exists(select from jsonb_array_elements(template) q
     where not ((q->>'id')::uuid=any(new.checklist_excluded_question_ids))) then return new; end if;
 elsif exists(select from public.preguntas_equipamento q
   where q.equipamento_id=new.id_equipamento and q.activa and not(q.id=any(new.checklist_excluded_question_ids))) then
   return new;
 end if;
 raise exception 'Debe quedar al menos una pregunta aplicable.';
end $$;
create trigger require_checklist_question before insert or update of checklist_excluded_question_ids on public.equipos
 for each row when (cardinality(new.checklist_excluded_question_ids)>0) execute function public.require_checklist_question();
