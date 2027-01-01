begin;
-- A label outlives edits and retirement. Keep tombstones on hard delete.
lock table public.equipos in share row exclusive mode;
create table public.equipment_qr_labels (
  code text not null check (code = upper(btrim(code)) and code <> ''),
  equipment_id uuid references public.equipos(id) on delete set null,
  ambiguous boolean not null default false
);
create unique index equipment_qr_owner on public.equipment_qr_labels(code) where not ambiguous;
create unique index equipment_qr_by_id on public.equipment_qr_labels(equipment_id,code);
alter table public.equipment_qr_labels enable row level security;
revoke all on public.equipment_qr_labels from anon, authenticated, public;
grant select on public.equipment_qr_labels to authenticated;
create policy readable_equipment_labels on public.equipment_qr_labels for select to authenticated
using (exists (select from public.equipos e where e.id = equipment_id));

-- Imported history may refer to a consolidated source. Use the surviving equipment ID.
with versions as (
  select id, codigo from public.equipos
  union all
  select h.equipo_id, v.detail->>'codigo' from public.equipos_historial h
  join public.equipos e on e.id=h.equipo_id
  cross join lateral (values(h.old_data),(h.new_data)) v(detail)
), labels as (
  select distinct id,upper(btrim(codigo)) as code from versions
  where nullif(btrim(codigo),'') is not null
)
insert into public.equipment_qr_labels(equipment_id,code,ambiguous)
select id,code,count(*) over(partition by code)>1 from labels;

do $$
begin
  if exists (select from public.equipment_qr_labels where code ~ '^GEMA-[A-F0-9]{32}$')
    then raise exception 'Hay etiquetas anteriores en el espacio reservado de QR'; end if;
end $$;
create function gema_internal.keep_equipment_label() returns trigger
language plpgsql security definer set search_path='' as $$
declare label text := upper(btrim(new.codigo));
begin
  if tg_op='UPDATE' then
    if old.id is distinct from new.id then raise exception 'No se puede cambiar la identidad del activo'; end if;
    if upper(btrim(old.codigo)) is not distinct from label then return null; end if;
  end if;
  if label ~ '^GEMA-[A-F0-9]{32}$' or exists (
     select from public.equipment_qr_labels where code=label and ambiguous
  ) then raise exception 'Código reservado por una etiqueta QR' using errcode='23505'; end if;
  insert into public.equipment_qr_labels(code,equipment_id) values(label,new.id)
  on conflict(code) where not ambiguous do nothing;
  if not found and not exists (select from public.equipment_qr_labels
     where code=label and equipment_id=new.id and not ambiguous)
    then raise exception 'Código reservado por una etiqueta anterior' using errcode='23505'; end if;
  return null;
end $$;
revoke all on function gema_internal.keep_equipment_label() from public,anon,authenticated;
create trigger keep_equipment_label after insert or update of codigo,id on public.equipos
for each row execute function gema_internal.keep_equipment_label();

-- Keep room, membership, timestamp, permission and replay checks intact.
do $$
declare
  body text := pg_get_functiondef('public.submit_checklist_room(jsonb)'::regprocedure);
  previous text := $old$nullif(btrim(e.codigo),'')=proof->>'qrCode'$old$;
begin
  if strpos(body,previous)=0 then raise exception 'Validación QR de cuartos desconocida'; end if;
  execute replace(body,previous,$new$(
    upper(btrim(proof->>'qrCode'))='GEMA-'||upper(replace(e.id::text,'-',''))
    or exists (select from public.equipment_qr_labels l where l.equipment_id=e.id
       and l.code=upper(btrim(proof->>'qrCode')) and not l.ambiguous)
  )$new$);
end $$;
-- Do not suggest a previously printed serial after renaming the last unit.
do $$
declare
  body text := pg_get_functiondef('gema_internal.vrf_state(uuid)'::regprocedure);
  previous text := 'from public.equipos e where e.id_property=p),';
begin
  if strpos(body,previous)=0 then raise exception 'Secuencia VRV desconocida'; end if;
  execute replace(body,previous,$new$from (
     select l.code as codigo from public.equipment_qr_labels l
     join public.equipos asset on asset.id=l.equipment_id
     where asset.id_property=p
   ) e),$new$);
end $$;
notify pgrst,'reload schema';
commit;
