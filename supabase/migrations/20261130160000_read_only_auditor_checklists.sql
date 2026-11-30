-- Preserve the asset, schedule and assignment checks in the submission policy.
-- This restriction also applies to pending submissions from older app versions.
create policy gema_checklist_response_auditor_no_insert
on public.checklist_response as restrictive for insert to authenticated
with check ((select public.get_user_role()) is distinct from 'AUDITOR');

create policy gema_checklist_response_auditor_no_delete
on public.checklist_response as restrictive for delete to authenticated
using ((select public.get_user_role()) is distinct from 'AUDITOR');
