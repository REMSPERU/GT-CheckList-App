-- Restrict this change to the sanitary pump families used by Inventario.
-- Keep the previous label as detail. Location-only or conflicting labels need review.
with pump_labels as (
  select e.id, e.equipment_detail,
    translate(lower(concat_ws(' ', e.equipment_detail->>'tipo', e.equipment_detail->>'tipo_bomba')),
      'áéíóúü', 'aeiouu') as label
  from public.equipos as e
  join public.equipamentos as t on t.id = e.id_equipamento
  where upper(btrim(t.abreviatura)) in ('BA', 'BELEC', 'BOMBA_ELECTRICA', 'BOMBA_ELECTRICA_PTAG',
      'BDS', 'BDESG', 'BOMBA_DESAGUE_SUMIDERO')
    and jsonb_typeof(e.equipment_detail) = 'object'
    and (e.equipment_detail->>'tipo' is null
      or e.equipment_detail->>'tipo' not in ('Bomba de agua', 'Desagüe', 'Sumidero'))
), classified as (
  select id, equipment_detail,
    case
      when label ~ '\msumideros?\M' and label ~ '\mdesagues?\M' then null
      when label ~ '\msumideros?\M' then 'Sumidero'
      when label ~ '\mdesagues?\M' then 'Desagüe'
      when label ~ '\m(agua|potable|tratad[ao])\M' then 'Bomba de agua'
    end as pump_type
  from pump_labels
)
update public.equipos as e
set equipment_detail = c.equipment_detail
  || jsonb_build_object('tipo', c.pump_type)
  || case
    when nullif(btrim(c.equipment_detail->>'tipo'), '') is not null
      and translate(lower(btrim(c.equipment_detail->>'tipo')), 'áéíóúü', 'aeiouu')
        <> translate(lower(c.pump_type), 'áéíóúü', 'aeiouu')
    then jsonb_build_object('detalle_tipo_bomba', concat_ws(' · ',
      nullif(btrim(c.equipment_detail->>'detalle_tipo_bomba'), ''), btrim(c.equipment_detail->>'tipo')))
    else '{}'::jsonb
  end,
  updated_at = now()
from classified as c
where e.id = c.id
  and e.equipment_detail = c.equipment_detail
  and c.pump_type is not null;

-- Reuse the existing authorization and duplicate-code checks for web equipment.
create function public.create_gema_web_pump(
  p_property_id uuid,
  p_equipment_type_id uuid,
  p_code text,
  p_location text,
  p_location_detail text,
  p_pump_type text
) returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  asset_id uuid;
begin
  if p_pump_type is null or p_pump_type not in ('Bomba de agua', 'Desagüe', 'Sumidero')
    or not exists (
      select 1 from public.equipamentos as t
      where t.id = p_equipment_type_id
        and upper(btrim(t.abreviatura)) in ('BA', 'BELEC', 'BOMBA_ELECTRICA', 'BOMBA_ELECTRICA_PTAG',
      'BDS', 'BDESG', 'BOMBA_DESAGUE_SUMIDERO')
    )
  then
    raise exception 'Selecciona un tipo de bomba válido' using errcode = '22023';
  end if;

  asset_id := public.create_gema_web_equipment(
    p_property_id, p_equipment_type_id, p_code, p_location, p_location_detail
  );
  update public.equipos
    set equipment_detail = equipment_detail || jsonb_build_object('tipo', p_pump_type)
    where id = asset_id;
  if not found then
    raise exception 'No se pudo guardar el tipo de bomba' using errcode = '42501';
  end if;
  return asset_id;
end;
$$;

revoke execute on function public.create_gema_web_pump(uuid, uuid, text, text, text, text) from public;
grant execute on function public.create_gema_web_pump(uuid, uuid, text, text, text, text) to authenticated;
