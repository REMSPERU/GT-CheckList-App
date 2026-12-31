-- Return only brand names. Do not transfer asset sheets or locations to the picker.
create or replace function public.gema_hvac_brands()
returns text[] language plpgsql stable security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  role_name text := public.get_user_role();
begin
  if coalesce(role_name,'') not in ('SUPERADMIN','SUPERVISOR','AUDITOR')
    or not public.gema_web_session_is_active(actor, auth.jwt()->>'session_id')
  then raise insufficient_privilege; end if;
  return (
    with kinds as materialized (
      select id from public.equipamentos
      where id_sistema in (select id_sistema from public.equipamentos where abreviatura='VRF')
         or (id_sistema is null and abreviatura in ('INA','EXM','EXA'))
    ), sites as materialized (
      select id from public.properties where is_active
        and (role_name='SUPERADMIN' or public.can_read_property(id,actor))
    ), hvac as materialized (
      select e.equipment_detail as d, e.estatus from public.equipos e
        join kinds k on k.id=e.id_equipamento join sites s on s.id=e.id_property
      ), sheets as materialized (
      select d from hvac where not gema_internal.retired(estatus)
    ), raw(value) as (
      select m.nombre from kinds k join public.equipamento_marca em on em.id_equipamento=k.id
        join public.marca m on m.id=em.id_marca
      union all
      select v from sheets cross join lateral unnest(array[
        d->>'marca',d->>'marca_motor',d->>'marca_catalogo',d->>'marca_otro',
        d->>'marca_vdf',d#>>'{vdf,marca}'
      ]) v
      union all
      select part->>'marca' from sheets cross join lateral jsonb_array_elements(
        case when jsonb_typeof(d::jsonb->'subcomponentes')='array' then d::jsonb->'subcomponentes' else '[]'::jsonb end
      ) part
    ), names as materialized (
      select distinct upper(trim(regexp_replace(value,'[[:space:]]+',' ','g'))) as brand
      from (select distinct value from raw where value is not null) unique_names
    )
    select coalesce(array_agg(brand order by brand),'{}'::text[]) from names
      where brand not in ('','-','S/M','S/N','N/A','SIN MARCA','OTRO','OTRA','OTROS','OTRAS','SIN DATO','NO APLICA')
        and brand !~ '^[0-9., ]+ *(HP|KW|BTU|V)?$|^(N/S |(SU )?EVAPORADOR )'
        and length(brand)<=100
  );
end $$;
revoke all on function public.gema_hvac_brands() from public,anon;
grant execute on function public.gema_hvac_brands() to authenticated;
