begin;

-- Preferir el punto que ya reciben los técnicos. Solo completar fichas sin
-- coordenadas ni control de visitas y con un marcador válido del inventario.
update public.properties p
set longitude = (i.sheet->'coords'->>0)::float8,
    latitude = (i.sheet->'coords'->>1)::float8
from public.property_information i
where i.property_id=p.id and p.latitude is null and p.longitude is null
  and p.checklist_location_radius_m is null
  and i.sheet->'approximate'='false'::jsonb
  and jsonb_typeof(i.sheet->'coords'->0)='number'
  and jsonb_typeof(i.sheet->'coords'->1)='number'
  and (i.sheet->'coords'->>0)::numeric between -180 and 180
  and (i.sheet->'coords'->>1)::numeric between -90 and 90
  and i.sheet->'coords'<>'[0,0]'::jsonb;

update public.property_information i
set sheet=(i.sheet-'coords'-'approximate') ||
  case when i.sheet->'coords'=jsonb_build_array(p.longitude,p.latitude)
       then '{}'::jsonb else '{"paths":[]}'::jsonb end
from public.properties p where p.id=i.property_id;
alter table public.property_information add constraint property_sheet_without_point
  check (not (sheet ?| array['coords','approximate']));

-- Invalidar el croquis también si cambia el punto fuera de la ficha.
create function gema_internal.clear_property_map() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.property_information set sheet=sheet || '{"paths":[]}'::jsonb
    where property_id=new.id and sheet->'paths'<>'[]'::jsonb;
  return new;
end $$;
revoke all on function gema_internal.clear_property_map() from public, anon, authenticated;
create trigger property_map_changed after update of latitude,longitude on public.properties
for each row when (old.latitude is distinct from new.latitude or old.longitude is distinct from new.longitude)
execute function gema_internal.clear_property_map();

-- Una sola transacción para el punto del catálogo y el resto de la ficha.
create function public.gema_save_property_info(p_property uuid,p_actor uuid,p_revision integer,
  p_previous jsonb,p_sheet jsonb) returns integer
language plpgsql security invoker set search_path='' as $$
declare
  site public.properties%rowtype;
  version integer;
  coords jsonb:=p_sheet->'coords';
  current_point jsonb;
  x float8;
  y float8;
begin
  if not exists(select from public.users where id=p_actor and role='SUPERADMIN'
    and is_active and archived_at is null) then raise insufficient_privilege; end if;
  select * into strict site from public.properties where id=p_property for update;
  current_point:=case when site.longitude is null or site.latitude is null then 'null'::jsonb
    else jsonb_build_array(site.longitude,site.latitude) end;
  select revision into version from public.property_information where property_id=p_property for update;
  if coalesce(version,0) is distinct from p_revision or current_point is distinct from coalesce(p_previous,'null'::jsonb)
    then return null; end if;
  if coords is null or p_sheet->'approximate'='true'::jsonb then raise invalid_parameter_value; end if;
  if coords is distinct from current_point then
    if coords='null'::jsonb then
      if site.checklist_location_radius_m>0 then raise invalid_parameter_value; end if;
    else
      if jsonb_typeof(coords)<>'array' or jsonb_array_length(coords)<>2
         or jsonb_typeof(coords->0)<>'number' or jsonb_typeof(coords->1)<>'number'
         then raise invalid_parameter_value; end if;
      x:=(coords->>0)::float8;
      y:=(coords->>1)::float8;
      if abs(x)>180 or abs(y)>90 or (x=0 and y=0) then raise invalid_parameter_value; end if;
    end if;
    update public.properties set latitude=y,longitude=x where id=p_property;
    p_sheet:=p_sheet || '{"paths":[]}'::jsonb;
  end if;
  insert into public.property_information(property_id,sheet,revision,updated_by,updated_at)
  values(p_property,p_sheet-'coords'-'approximate',p_revision+1,p_actor,now())
  on conflict(property_id) do update set sheet=excluded.sheet,revision=excluded.revision,
    updated_by=p_actor,updated_at=now();
  return p_revision+1;
end $$;
revoke all on function public.gema_save_property_info(uuid,uuid,integer,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.gema_save_property_info(uuid,uuid,integer,jsonb,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
