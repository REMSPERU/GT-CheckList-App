begin;
-- The copied assets keep their IDs, technical data, links and audit history.
-- Only the original property can claim a label copied into the Stark test set.
set local lock_timeout = '4s';
lock table public.equipos in share row exclusive mode;
create temporary table stark_test_labels (
  asset uuid primary key, copied text not null, replacement text unique not null
) on commit drop;
insert into stark_test_labels values
  ('05f8654a-5dc2-468e-b48e-99f421fa0762', 'BAS-LUZ-033', 'STARK-QA-001'),
  ('8eb63d2b-d492-4dae-8be6-0627ca2fc400', 'FORU-PAT-003', 'STARK-QA-002'),
  ('52706ecc-61b3-4fb8-bc10-99f6e2b26000', 'FORU-PAT-004', 'STARK-QA-003'),
  ('d14cd926-9b62-4ec8-9516-403736369115', 'ORQ-TBELEC-011', 'STARK-QA-004'),
  ('68ab65bc-c609-4996-9e06-5ea467e4e12c', 'ORQ-TBELEC-014', 'STARK-QA-005'),
  ('95ee879c-5d93-4157-b8a4-b5c7d59084a2', 'ORQ-TBELEC-015', 'STARK-QA-006'),
  ('d14cd926-9b62-4ec8-9516-403736369145', 'ORQ-TBELEC-019', 'STARK-QA-007'),
  ('73c72712-1efc-4188-b204-def611f3a25a', 'ORQ-TBELEC-079', 'STARK-QA-008'),
  ('6a9d0d69-df12-44a5-abe6-3df078f1fb20', 'STARK-DUP-001', 'STARK-QA-009'),
  ('da48f8b3-4575-4c51-ab9c-18ab40c49bc3', 'STARK-DUP-001', 'STARK-QA-010'),
  ('2e266787-15c7-448b-a276-63647c2eb1a2', 'STARK-DUP-002', 'STARK-QA-011'),
  ('7814a994-2aec-4bee-b7ee-862f9ccfa4d8', 'STARK-DUP-002', 'STARK-QA-012'),
  ('be4b8707-1914-4e26-9bf7-4725f4fa9bf8', 'STARK-DUP-002', 'STARK-QA-013');

do $$
begin
  if exists (
    select from stark_test_labels t join public.equipos e on e.id=t.asset
    where e.id_property is distinct from 'd42ef9f1-2db9-4c57-a623-40066dd79719'::uuid
       or e.codigo is distinct from t.copied
       or exists (select from public.checklist_response r where r.equipo_id=e.id)
  ) then raise exception 'Revisar fichas de prueba de Torre Stark antes de continuar'; end if;
end $$;

update public.equipos e set codigo=t.replacement
from stark_test_labels t where e.id=t.asset;

-- Invalidate copied aliases only. Retain an unassignable tombstone for test-only codes.
update public.equipment_qr_labels l set equipment_id=null
from stark_test_labels t where l.equipment_id=t.asset and l.code=t.copied and l.ambiguous;

update public.equipment_qr_labels l set ambiguous=false
where l.ambiguous and l.equipment_id is not null
  and l.code in (select copied from stark_test_labels)
  and 1=(select count(*) from public.equipment_qr_labels x
         where x.code=l.code and x.equipment_id is not null);

delete from public.equipment_qr_labels l
where l.equipment_id is null and l.ambiguous and l.code in (select copied from stark_test_labels)
  and exists (select from public.equipment_qr_labels x where x.code=l.code and not x.ambiguous);
commit;
