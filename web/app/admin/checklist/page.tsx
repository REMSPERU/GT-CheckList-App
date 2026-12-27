'use client';

import { Suspense } from 'react';
import { redirect, useSearchParams } from 'next/navigation';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { getGemaPermissions } from '../../../../types/gema-role';

function ChecklistEntry() {
  const { user } = useAdminSession();
  const query = useSearchParams().toString();
  if (!user?.is_active) return null;
  // Los enlaces anteriores al panel general abrían respuestas filtradas.
  if (!query && getGemaPermissions(user.role).canScheduleChecklists)
    return redirect('/admin/checklist/cumplimiento');
  return redirect('/admin/checklist/respuestas' + (query ? '?' + query : ''));
}

export default function AdminChecklistPage() {
  return (
    <Suspense fallback={null}>
      <ChecklistEntry />
    </Suspense>
  );
}
