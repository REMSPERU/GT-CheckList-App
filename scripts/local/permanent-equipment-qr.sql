-- Local QA only. Keep all edits inside the rolled-back transaction.
begin;
do $$
declare
  asset uuid := (select id from public.equipos where codigo='LEU-FACO-048');
  other uuid := (select id from public.equipos where codigo='LEU-FACO-049');
  stable text := 'GEMA-'||upper(replace(asset::text,'-',''));
begin
  assert asset is not null and other is not null;
  update public.equipos set codigo='LEU-QR-TEST-A' where id=asset;
  update public.equipos set codigo='LEU-QR-TEST-B' where id=asset;
  assert (select count(*) from public.equipment_qr_labels where equipment_id=asset
    and code in ('LEU-FACO-048','LEU-QR-TEST-A','LEU-QR-TEST-B') and not ambiguous)=3;
  begin
    update public.equipos set codigo='LEU-FACO-048' where id=other;
    raise exception 'Se permitió reutilizar la etiqueta';
  exception when unique_violation then null;
  end;
  begin
    update public.equipos set codigo=stable where id=other;
    raise exception 'Se permitió suplantar una etiqueta permanente';
  exception when unique_violation then null;
  end;
  update public.equipos set codigo='LEU-FACO-048' where id=asset;
  assert (select count(*) from public.equipment_qr_labels where code='LEU-FACO-048' and equipment_id=asset)=1;
end $$;
rollback;

-- Reach the period guard with valid labels. Invalid QR must fail before this guard.
begin;
do $$
declare z record; payload jsonb; scanned text;
begin
select r.id room_id,r.version,e.id,e.codigo,u.id tech into strict z from checklist_rooms r join equipos e on e.id=any(r.asset_ids) join user_properties up on up.property_id=r.property_id join users u on u.id=up.user_id and u.role='TECNICO' and u.is_active join checklist_schedules cs on cs.property_id=e.id_property and cs.equipamento_id=e.id_equipamento and cs.is_active join equipment_qr_labels l on l.equipment_id=e.id and l.code=e.codigo and not l.ambiguous where r.active limit 1;
update equipos set codigo='QA-ROOM-TEST-001' where id=z.id;
perform set_config('request.jwt.claim.sub',z.tech::text,true);
foreach scanned in array array[z.codigo,'GEMA-'||upper(replace(z.id::text,'-','')),'QA-ROOM-TEST-001','WRONG-QR'] loop
payload:=jsonb_build_object('room_id',z.room_id,'room_version',z.version,'equipo_id',z.id,'user_created',z.tech,'client_submission_id',gen_random_uuid(),'submitted_at',now(),'period_start','2000-01-01','respuestas_json',jsonb_build_object('verification',jsonb_build_object('qrEquipmentId',z.id,'qrCode',scanned,'qrScannedAt',now())));
begin
perform public.submit_checklist_room(payload);
raise exception 'unexpected submission';
exception when insufficient_privilege then assert scanned='WRONG-QR'; when others then assert scanned<>'WRONG-QR' and sqlerrm='Período del cuarto incorrecto.',sqlerrm;
end;
end loop;
end $$;
rollback;