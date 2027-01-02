'use client';

import { RequestStatus } from '@/components/ui/request-status';
import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

import { useAdminSession } from '@/hooks/auth/use-admin-session';

interface AdminUsersLayoutProps {
  children: ReactNode;
}

export default function AdminUsersLayout({ children }: AdminUsersLayoutProps) {
  const router = useRouter();
  const { user, isCheckingSession } = useAdminSession();

  useEffect(() => {
    if (!isCheckingSession && user?.role !== 'SUPERADMIN') {
      router.replace('/admin');
    }
  }, [isCheckingSession, router, user?.role]);

  if (isCheckingSession || user?.role !== 'SUPERADMIN') {
    return (
      <main className="grid min-h-[360px] place-items-center gap-3">
        <RequestStatus centered>Validando permisos…</RequestStatus>
      </main>
    );
  }

  return children;
}
