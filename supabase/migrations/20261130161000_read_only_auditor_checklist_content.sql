create policy gema_checklist_questions_auditor_no_insert
on public.preguntas_equipamento as restrictive for insert to authenticated
with check ((select public.get_user_role()) is distinct from 'AUDITOR');

create policy gema_checklist_questions_auditor_no_update
on public.preguntas_equipamento as restrictive for update to authenticated
using ((select public.get_user_role()) is distinct from 'AUDITOR');

create policy gema_checklist_questions_auditor_no_delete
on public.preguntas_equipamento as restrictive for delete to authenticated
using ((select public.get_user_role()) is distinct from 'AUDITOR');

-- The maintenance bucket also contains files from other modules.
create policy gema_checklist_photos_auditor_no_insert
on storage.objects as restrictive for insert to authenticated
with check (bucket_id <> 'maintenance' or name not like 'checklists/%'
  or (select public.get_user_role()) is distinct from 'AUDITOR');

-- The USING expression also checks the new row, including a move into this folder.
create policy gema_checklist_photos_auditor_no_update
on storage.objects as restrictive for update to authenticated
using (bucket_id <> 'maintenance' or name not like 'checklists/%'
  or (select public.get_user_role()) is distinct from 'AUDITOR');

create policy gema_checklist_photos_auditor_no_delete
on storage.objects as restrictive for delete to authenticated
using (bucket_id <> 'maintenance' or name not like 'checklists/%'
  or (select public.get_user_role()) is distinct from 'AUDITOR');
