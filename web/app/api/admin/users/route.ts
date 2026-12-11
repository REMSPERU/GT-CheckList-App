import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import {
  ADMIN_ROLE_OPTIONS,
  createAdminUser,
  listAdminUsers,
  listAssignableProperties,
  listProviderCompanies,
} from '@/services/admin/users.service';
import { requireSuperAdminSession } from '@/services/auth/server-auth.service';
import type { AdminUserCreateInput } from '@/types/admin';

const ALLOWED_ROLES = new Set(ADMIN_ROLE_OPTIONS.map(item => item.value));

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function validateUserInput(input: AdminUserCreateInput) {
  if (!input.email?.trim() || !isValidEmail(input.email.trim())) {
    return 'Correo invalido';
  }

  if (!input.role || !ALLOWED_ROLES.has(input.role)) {
    return 'Rol invalido';
  }

  if (input.role === 'PROVEEDOR' && !input.companyId)
    return 'Selecciona la empresa del proveedor';

  if (
    input.propertyId != null &&
    !z.string().uuid().safeParse(input.propertyId).success
  ) {
    return 'El inmueble seleccionado no es válido.';
  }
  if (!input.generatePassword && (input.password?.trim().length ?? 0) < 8) {
    return 'La contraseña debe tener al menos 8 caracteres';
  }

  return null;
}

export async function GET(request: NextRequest) {
  try {
    const { supabase } = await requireSuperAdminSession(request);
    const [users, properties, companies] = await Promise.all([
      listAdminUsers(supabase),
      listAssignableProperties(supabase),
      listProviderCompanies(supabase),
    ]);

    return NextResponse.json({ users, properties, companies });
  } catch (error) {
    if (error instanceof Error && error.message === 'UNAUTHENTICATED') {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    if (error instanceof Error && error.message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
    }

    console.error('[admin-users] Failed to load users', error);

    return NextResponse.json(
      { error: 'La gestión de usuarios no está disponible en este momento.' },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const { supabase, user } = await requireSuperAdminSession(request);

    const body = (await request.json()) as AdminUserCreateInput;
    const validationError = validateUserInput(body);

    if (validationError) {
      return NextResponse.json({ error: validationError }, { status: 400 });
    }

    const result = await createAdminUser(supabase, body, user.id);

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === 'UNAUTHENTICATED') {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    if (error instanceof Error && error.message === 'FORBIDDEN') {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
    }

    const message =
      error instanceof Error ? error.message : 'No se pudo crear el usuario';

    return NextResponse.json({ error: message }, { status: 400 });
  }
}
