'use client';
import { redirect } from 'next/navigation';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { AdminChecklistRoutePage } from '@/components/admin/admin-checklist-workspace';

export default function AdminChecklistQuestionsPage() {
  const { user } = useAdminSession();
  if (user?.role === 'SUPERADMIN')
    redirect('/admin/checklist/configuracion?seccion=plantillas');
  return <AdminChecklistRoutePage activeTab="questions" />;
}
