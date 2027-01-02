'use client';

import { RequestStatus } from '@/components/ui/request-status';
import { type ReactNode, useState, useEffect } from 'react';

import { TrackingProvider } from './admin/tracking-inbox';
import { AdminNavigation } from './admin-navigation';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  Wrench,
  Building2,
  Calendar,
  ClipboardCheck,
  FileSearch,
  Users,
  type LucideIcon,
  Receipt,
  ClipboardList,
  TrendingUp,
} from 'lucide-react';

import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { getGemaPermissions } from '../../types/gema-role';

interface AdminShellProps {
  children: ReactNode;
}

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  superadminOnly?: boolean;
  allowedRoles?: string[];
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'GENERAL',
    items: [
      {
        href: '/admin',
        label: 'Dashboard',
        icon: LayoutDashboard,
        superadminOnly: true,
      },
    ],
  },
  {
    title: 'INVENTARIO',
    items: [
      {
        href: '/admin/equipos',
        label: 'Activos',
        icon: Wrench,
      },
      {
        href: '/admin/inmuebles',
        label: 'Inmuebles',
        icon: Building2,
      },
    ],
  },
  {
    title: 'OPERACIONES',
    items: [
      {
        href: '/admin/mantenimientos',
        label: 'Mantenimientos',
        icon: Calendar,
      },
      {
        href: '/admin/checklist',
        label: 'Checklists',
        icon: ClipboardCheck,
      },
      {
        href: '/admin/auditorias',
        label: 'Auditorías',
        icon: FileSearch,
      },
      {
        href: '/admin/avance-proyectos',
        label: 'Avance de proyectos',
        icon: TrendingUp,
        superadminOnly: true,
      },
    ],
  },
  {
    title: 'ALEXPERTO',
    items: [
      {
        href: '/admin/alexperto/cotizaciones',
        label: 'Cotizaciones',
        icon: Receipt,
        allowedRoles: ['AUDITOR', 'SUPERADMIN'],
      },
      {
        href: '/admin/alexperto/solicitudes',
        label: 'Solicitudes',
        icon: ClipboardList,
        allowedRoles: ['AUDITOR', 'SUPERADMIN'],
      },
    ],
  },
  {
    title: 'SISTEMA',
    items: [
      {
        href: '/admin/usuarios',
        label: 'Usuarios',
        icon: Users,
        superadminOnly: true,
      },
    ],
  },
];

export function AdminShell({ children }: AdminShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isCheckingSession, sessionError, handleSignOut } =
    useAdminSession();

  const [isSigningOut, setIsSigningOut] = useState(false);

  // Security routing guard for roles
  const isUnauthorizedRoute = (() => {
    if (isCheckingSession || !user) return false;

    if (pathname === '/admin/checklist/seguimiento')
      return !['AUDITOR', 'SUPERADMIN'].includes(user.role);
    if (pathname === '/admin/checklist/cumplimiento') {
      return !getGemaPermissions(user.role).canScheduleChecklists;
    }

    if (user.role === 'PROVEEDOR') {
      return pathname !== '/admin/mantenimientos';
    }

    if (user.role === 'AUDITOR' && pathname === '/admin/checklist/preguntas')
      return true;

    if (user.role === 'TECNICO') {
      if (
        [
          '/admin/checklist/preguntas',
          '/admin/checklist/programaciones',
          '/admin/checklist/configuracion',
          '/admin/checklist/calendario',
          '/admin/checklist/extraordinarios',
        ].includes(pathname)
      )
        return true;
      return (
        pathname !== '/admin/checklist' &&
        !pathname.startsWith('/admin/checklist/respuestas/') &&
        pathname !== '/admin/checklist/respuestas' &&
        !/^\/admin\/checklist\/[^/]+$/.test(pathname)
      );
    }

    if (
      pathname.startsWith('/admin/checklist/programaciones') ||
      pathname.startsWith('/admin/checklist/configuracion') ||
      pathname.startsWith('/admin/checklist/extraordinarios') ||
      pathname.startsWith('/admin/checklist/calendario')
    ) {
      return !getGemaPermissions(user.role).canScheduleChecklists;
    }

    if (pathname.startsWith('/admin/alexperto')) {
      return user.role !== 'AUDITOR' && user.role !== 'SUPERADMIN';
    }

    if (pathname.startsWith('/admin/usuarios')) {
      return user.role !== 'SUPERADMIN';
    }

    if (pathname.startsWith('/admin/avance-proyectos')) {
      return user.role !== 'SUPERADMIN';
    }

    return false;
  })();

  useEffect(() => {
    if (isUnauthorizedRoute) {
      router.replace(
        user?.role === 'PROVEEDOR'
          ? '/admin/mantenimientos'
          : '/admin/checklist',
      );
    }
  }, [isUnauthorizedRoute, router, user?.role]);

  const handleSignOutConfirmed = async () => {
    setIsSigningOut(true);
    try {
      await handleSignOut();
    } finally {
      setIsSigningOut(false);
    }
  };

  if (sessionError) {
    return (
      <div className="grid min-h-screen place-items-center bg-[#f0f4f3] px-6">
        <div className="grid justify-items-center gap-3">
          <p role="alert" className="text-sm font-semibold text-slate-900">
            {sessionError}
          </p>
          <button
            type="button"
            className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white"
            onClick={() => window.location.reload()}>
            Recargar página
          </button>
        </div>
      </div>
    );
  }

  if (isCheckingSession) {
    return (
      <div className="grid min-h-screen place-items-center gap-3 bg-[#f0f4f3]">
        <div className="flex flex-col items-center gap-4">
          <strong className="text-2xl tracking-tight text-[#18283a]">
            GEMA
          </strong>
          <RequestStatus>Validando sesión…</RequestStatus>
        </div>
      </div>
    );
  }

  if (!user) return null;

  const roleLabelMap: Record<string, string> = {
    SUPERADMIN: 'Superadministrador',
    ADMIN: 'Administrador',
    AUDITOR: 'Auditor',
    PROVEEDOR: 'Proveedor',
    SUPERVISOR: 'Supervisor',
    TECNICO: 'Técnico',
  };

  const userRoleDisplay = user?.role
    ? (roleLabelMap[user.role] ?? user.role)
    : 'Usuario';

  const visibleGroupItems = (group: NavGroup) =>
    group.items.filter(item => {
      if (item.superadminOnly && user?.role !== 'SUPERADMIN') {
        return false;
      }
      if (
        item.allowedRoles &&
        (!user?.role || !item.allowedRoles.includes(user.role))
      ) {
        return false;
      }
      if (user?.role === 'PROVEEDOR') {
        return item.href === '/admin/mantenimientos';
      }
      if (user?.role === 'TECNICO') {
        return item.href === '/admin/checklist';
      }
      return true;
    });
  const displayName =
    [user?.first_name?.trim(), user?.last_name?.trim()]
      .filter(Boolean)
      .join(' ') ||
    user?.email ||
    'Usuario';

  return (
    <TrackingProvider
      key={user.id + '-' + user.role}
      enabled={user.role === 'AUDITOR'}>
      <AdminNavigation
        key={user.id + '-' + user.role}
        groups={NAV_GROUPS.map(group => ({
          ...group,
          items: visibleGroupItems(group),
        })).filter(group => group.items.length)}
        name={displayName}
        role={userRoleDisplay}
        profile={
          user.canAudit || (user.primaryRole && user.primaryRole !== user.role)
            ? user
            : undefined
        }
        userId={user.id}
        busy={isSigningOut}
        onLogout={handleSignOutConfirmed}>
        {isUnauthorizedRoute ? null : children}
      </AdminNavigation>
    </TrackingProvider>
  );
}
