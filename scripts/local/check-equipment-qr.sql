-- Run before migration. Review each candidate against the physical label.
begin read only;
with versions as (
  select id, codigo from public.equipos
  union all
  select h.equipo_id, v.detail->>'codigo' from public.equipos_historial h
  join public.equipos e on e.id=h.equipo_id
  cross join lateral (values(h.old_data),(h.new_data)) v(detail)
), labels as (
  select distinct id,upper(btrim(codigo)) as code from versions
  where nullif(btrim(codigo),'') is not null
), conflicts as (
  select code from labels group by code
  having count(*) > 1 or code ~ '^GEMA-[A-F0-9]{32}$'
)
select l.code as etiqueta, e.id_property, e.id, e.codigo as codigo_actual,
       e.estatus, exists (select from public.checklist_rooms r
         where r.active and e.id=any(r.asset_ids)) as en_cuarto_activo
from conflicts c join labels l using(code) join public.equipos e on e.id=l.id
order by l.code,e.id_property,e.id;
rollback;
