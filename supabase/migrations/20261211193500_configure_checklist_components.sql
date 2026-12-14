-- Configure a real asset as a container. Each attached asset keeps its own
-- identity, history, template and schedule; its parent supplies the QR.
create function public.attach_checklist_component(p_parent uuid, p_code text)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  parent public.equipos%rowtype;
  child public.equipos%rowtype;
begin
  if public.get_user_role() is distinct from 'SUPERADMIN' then
    raise exception 'Se requiere una cuenta de administración.' using errcode = '42501';
  end if;
  select * into strict parent from public.equipos where id = p_parent for update;
  if parent.checklist_parent_id is not null or upper(parent.estatus) = 'INACTIVO' then
    raise exception 'Selecciona un activo principal habilitado.';
  end if;
  select * into strict child from public.equipos
  where id_property = parent.id_property and upper(btrim(codigo)) = upper(btrim(p_code))
  for update;
  if child.id = parent.id or upper(child.estatus) = 'INACTIVO' or
     (child.checklist_parent_id is not null and child.checklist_parent_id <> parent.id) or
     exists (select from public.equipos where checklist_parent_id = child.id) then
    raise exception 'Ese activo no puede vincularse como subcomponente.';
  end if;
  update public.equipos set checklist_parent_id = parent.id where id = child.id;
exception when no_data_found or too_many_rows then
  raise exception 'No se encontró un único activo con ese código en el inmueble.';
end $$;

revoke execute on function public.attach_checklist_component(uuid,text) from public, anon;
grant execute on function public.attach_checklist_component(uuid,text) to authenticated;

-- The component types and their questions come from the two sections in AOM-FO-008.
-- Percentages are normalized within each component so that each scores out of 100.
insert into public.equipamentos (id, nombre, abreviatura) values
  ('74db8729-b342-40ed-8a53-e22fb90466b3', 'Split · Condensador', 'SPL-CND'),
  ('2720c775-d709-4376-a390-11664db338e1', 'Split · Evaporador', 'SPL-EVP');

insert into public.preguntas_equipamento (id, equipamento_id, pregunta, orden, ponderado)
select (question->>'id')::uuid, component.type_id, question->>'text',
  position::integer, (question->>'weight')::numeric * 100
from (values
  ('11-1-condensador', '74db8729-b342-40ed-8a53-e22fb90466b3'::uuid),
  ('11-1-evaporador', '2720c775-d709-4376-a390-11664db338e1'::uuid)
) as component(source_key, type_id)
join public.checklist_template_library lib using (source_key)
cross join lateral jsonb_array_elements(lib.questions) with ordinality as q(question, position)
where lib.edition = '2026-12-10';

create function public.configure_split_components(p_parent uuid)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  parent public.equipos%rowtype;
  component record;
  v_code text;
begin
  if public.get_user_role() is distinct from 'SUPERADMIN' then
    raise exception 'Se requiere una cuenta de administración.' using errcode = '42501';
  end if;
  select * into strict parent from public.equipos where id = p_parent for update;
  if parent.checklist_parent_id is not null or parent.id_property is null
     or upper(parent.estatus) = 'INACTIVO' or nullif(trim(parent.codigo),'') is null
     or not exists (
       select from public.equipamentos t where t.id = parent.id_equipamento and
         (t.nombre ilike '%split%' or t.abreviatura ilike '%split%')
         and t.id not in ('74db8729-b342-40ed-8a53-e22fb90466b3','2720c775-d709-4376-a390-11664db338e1')
     ) then
    raise exception 'Selecciona un split activo con código de inventario.';
  end if;
  for component in select * from (values
    ('74db8729-b342-40ed-8a53-e22fb90466b3'::uuid, 'CND'),
    ('2720c775-d709-4376-a390-11664db338e1'::uuid, 'EVP')
  ) as types(id, suffix)
  loop
    if not exists (select from public.equipos where checklist_parent_id = parent.id
        and id_equipamento = component.id and upper(coalesce(estatus,'')) <> 'INACTIVO') then
      v_code := trim(parent.codigo) || '-' || component.suffix;
      if length(v_code) > 45 then raise exception 'El código del split es demasiado largo para generar los códigos de sus componentes.'; end if;
      perform pg_advisory_xact_lock(hashtextextended(parent.id_property::text || ':' || upper(v_code), 0));
      if exists (select from public.equipos where id_property = parent.id_property
          and upper(trim(codigo)) = upper(v_code)) then
        raise exception 'El código % ya existe. Revisa el inventario.', v_code;
      end if;
      insert into public.equipos(id_property,id_equipamento,codigo,ubicacion,detalle_ubicacion,estatus,checklist_parent_id,equipment_detail)
        values(parent.id_property,component.id,v_code,parent.ubicacion,parent.detalle_ubicacion,'ACTIVO',parent.id,'{}');
    end if;
    -- Adopt the current schedule once. Subsequent settings are independent.
    insert into public.checklist_schedules(property_id,equipamento_id,frequency,occurrences_per_day,
      window_start,window_end,timezone,start_date,end_date,is_active,execution_range_days,work_days,created_by)
    select property_id,component.id,frequency,occurrences_per_day,window_start,window_end,timezone,
      start_date,end_date,is_active,execution_range_days,work_days,auth.uid()
    from public.checklist_schedules where property_id = parent.id_property
      and equipamento_id = parent.id_equipamento
    on conflict (property_id,equipamento_id) do nothing;
  end loop;
end $$;
revoke execute on function public.configure_split_components(uuid) from public, anon;
grant execute on function public.configure_split_components(uuid) to authenticated;
