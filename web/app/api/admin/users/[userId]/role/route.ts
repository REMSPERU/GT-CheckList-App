import { NextResponse, type NextRequest } from 'next/server';

import {
  ADMIN_ROLE_OPTIONS,
  getAdminUser,
  manageAdminAccount,
} from '@/services/admin/users.service';
import { requireSuperAdminSession } from '@/services/auth/server-auth.service';
import type { AdminRole } from '@/types/auth';

interface RouteContext {
  params: Promise<{ userId: string }>;
}

const ALLOWED_ROLES = new Set(ADMIN_ROLE_OPTIONS.map(item => item.value));

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { userId } = await context.params;
    const body = (await request.json()) as {
      role?: AdminRole;
      companyId?: string | null;
    };

    if (!body.role || !ALLOWED_ROLES.has(body.role)) {
      return NextResponse.json({ error: 'Rol invalido' }, { status: 400 });
    }

    if (body.role === 'PROVEEDOR' && !body.companyId) {
      return NextResponse.json(
        { error: 'Selecciona la empresa del proveedor' },
        { status: 400 },
      );
    }

    const { supabase, user } = await requireSuperAdminSession(request);

    await manageAdminAccount(supabase, user.id, userId, 'role', {
      role: body.role,
      companyId: body.companyId ?? null,
    });
    const updatedUser = await getAdminUser(supabase, userId);

    return NextResponse.json({ user: updatedUser });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'ACCOUNT_SELF') {
      return NextResponse.json(
        { error: 'No puedes quitarte tu propio rol SUPERADMIN.' },
        { status: 409 },
      );
    }
    if (message === 'ACCOUNT_LAST_ADMIN') {
      return NextResponse.json(
        { error: 'Debe existir al menos un SUPERADMIN activo.' },
        { status: 409 },
      );
    }
    if (
      message === 'ACCOUNT_INVALID_COMPANY' ||
      message === 'ACCOUNT_INVALID_ROLE'
    ) {
      return NextResponse.json(
        { error: 'Revisa el rol y la empresa seleccionados.' },
        { status: 400 },
      );
    }
    if (message === 'ACCOUNT_NOT_FOUND') {
      return NextResponse.json(
        { error: 'La cuenta ya no existe.' },
        { status: 404 },
      );
    }
    if (
      message === 'UNAUTHENTICATED' ||
      message === 'FORBIDDEN' ||
      message === 'ACCOUNT_FORBIDDEN'
    ) {
      return NextResponse.json(
        { error: 'No autorizado' },
        { status: message === 'UNAUTHENTICATED' ? 401 : 403 },
      );
    }
    console.error('[admin-accounts] Failed to update role', error);
    return NextResponse.json(
      { error: 'No se pudo cambiar el rol.' },
      { status: 500 },
    );
  }
}
