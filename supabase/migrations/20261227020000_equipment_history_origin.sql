alter table public.equipos_historial
  add column if not exists source_equipo_id uuid,
  add column if not exists source_version integer;

comment on column public.equipos_historial.source_equipo_id is
  'ID de origen antes de consolidar una copia. No representa un cambio del estado del activo vigente.';
comment on column public.equipos_historial.source_version is
  'Versión original del movimiento dentro de la ficha de origen.';
