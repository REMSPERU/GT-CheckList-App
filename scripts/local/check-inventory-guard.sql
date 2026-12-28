do $$
declare target uuid; typ uuid;
begin
 select id_property,id_equipamento into target,typ from equipos where codigo='LEU-FACO-008';
 begin
 insert into equipos(id_property,id_equipamento,codigo) values(target,typ,'QA-LOCAL-1'),(target,typ,' qa-local-1 ');
 raise exception 'Falló duplicado interno';
 exception when unique_violation then if sqlerrm not like 'Código de activo duplicado:%' then raise;end if; end;
 begin
 insert into equipos(id_property,id_equipamento,codigo) values(target,typ,' leu-faco-008 ');
 raise exception 'Falló duplicado previo';
 exception when unique_violation then if sqlerrm not like 'Código de activo duplicado:%' then raise;end if;end;
 begin
 insert into equipos(id_property,id_equipamento,codigo) values(target,typ,'  ');
 raise exception 'Falló vacío';
 exception when check_violation then null;end;
 begin
 update equipos set codigo='LEU-FACO-008' where codigo='LEU-FACO-001';
 raise exception 'Falló cambio de código';
 exception when unique_violation then if sqlerrm not like 'Código de activo duplicado:%' then raise;end if;end;
 begin
 insert into equipos(id_property,id_equipamento,codigo) values(target,typ,'QA-LOCAL-1'),(target,typ,'QA-LOCAL-2');
 if (select count(*) from equipos where codigo like 'QA-LOCAL-%')<>2 then raise exception 'Falló lote válido';end if;
 raise sqlstate 'Z0001';
 exception when sqlstate 'Z0001' then null;end;
end $$;
select source,count(*) from gema_internal.equipment_import_errors group by 1;
