-- El QR se busca globalmente. Reservar también códigos de bajas y tolerar
-- únicamente las colisiones previas, hasta que se resuelvan por separado.
lock table public.equipos in share row exclusive mode;
create schema if not exists gema_internal;
revoke all on schema gema_internal from public,anon,authenticated;
create function gema_internal.inventory_key(code text) returns text
language sql immutable strict set search_path='' as $$
 select nullif(lower(btrim(code,E' \t\n\r')),'')
$$;
create table gema_internal.inventory_codes(
 code text primary key,
 uses integer not null check (uses>=0)
);
revoke all on gema_internal.inventory_codes from public,anon,authenticated;
insert into gema_internal.inventory_codes
select gema_internal.inventory_key(codigo),count(*) from public.equipos
where gema_internal.inventory_key(codigo) is not null group by 1;

create function gema_internal.reserve_equipment_code() returns trigger
language plpgsql security definer set search_path='' as $$
declare previous_key text; new_key text;
begin
 if tg_op<>'INSERT' then previous_key:=gema_internal.inventory_key(old.codigo);end if;
 if tg_op<>'DELETE' then
  new_key:=gema_internal.inventory_key(new.codigo);
  if tg_op='UPDATE' and new_key is not distinct from previous_key then return null;end if;
  if new_key is null then raise exception 'El código del activo es obligatorio' using errcode='23514';end if;
  insert into gema_internal.inventory_codes(code,uses) values(new_key,1) on conflict(code) do nothing;
  if not found then raise exception 'Código de activo duplicado: %',new.codigo using errcode='23505',constraint='equipos_codigo_unico';end if;
 end if;
 if previous_key is not null then
  update gema_internal.inventory_codes set uses=uses-1 where code=previous_key;
  delete from gema_internal.inventory_codes where code=previous_key and uses=0;
 end if;
 return null;
end $$;
revoke all on function gema_internal.reserve_equipment_code() from public,anon,authenticated;
create trigger enforce_equipment_code after insert or update of codigo or delete on public.equipos
 for each row execute function gema_internal.reserve_equipment_code();

-- Vista de prevalidación interna para las dos tablas de preparación.
create view gema_internal.equipment_import_errors as
with staged as (
 select 'import_equipos_preview' as source,source_id::text as source_id,codigo from public.import_equipos_preview
 union all select 'equipos_temp',mysql_id::text,codigo from public.equipos_temp
), identified as (
 select *,gema_internal.inventory_key(codigo) as key,
 count(*) over(partition by source,gema_internal.inventory_key(codigo)) as copies from staged
)
select source,source_id,codigo,key is null as missing,copies>1 as repeated,c.code is not null as registered
 from identified i left join gema_internal.inventory_codes c on c.code=i.key
 where key is null or copies>1 or c.code is not null;
revoke all on gema_internal.equipment_import_errors from public,anon,authenticated;
