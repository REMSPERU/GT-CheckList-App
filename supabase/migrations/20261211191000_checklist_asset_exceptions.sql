-- Part of the asset inventory so both full and incremental downloads include it.
alter table public.equipos add column checklist_excluded_question_ids uuid[]
  not null default '{}';

create function public.guard_checklist_asset_exclusions()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if cardinality(new.checklist_excluded_question_ids) = 0 then return new; end if;
  elsif new.checklist_excluded_question_ids is not distinct from old.checklist_excluded_question_ids then
    return new;
  end if;
  if auth.role() in ('anon', 'authenticated') and public.get_user_role() is distinct from 'SUPERADMIN' then
    raise insufficient_privilege;
  end if;
  return new;
end;
$$;

create trigger guard_checklist_asset_exclusions
before insert or update of checklist_excluded_question_ids on public.equipos
for each row execute function public.guard_checklist_asset_exclusions();

-- Serialize individual toggles so two editors changing different questions
-- cannot overwrite one another's settings.
create function public.set_checklist_asset_question(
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
    select t.questions into published from public.current_checklist_property_templates t
      where t.property_id = asset.id_property and t.equipamento_id = asset.id_equipamento;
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

revoke all on function public.set_checklist_asset_question(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_checklist_asset_question(uuid, uuid, boolean) to authenticated;
