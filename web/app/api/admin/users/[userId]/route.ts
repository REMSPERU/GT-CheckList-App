import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import {
  getAdminUser,
  manageAdminAccount,
  updateAdminAccountEmail,
} from '@/services/admin/users.service';
import { requireSuperAdminSession } from '@/services/auth/server-auth.service';

interface RouteContext {
  params: Promise<{ userId: string }>;
}

const uuid = z.string().uuid();
const actionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('profile'),
    profile: z.object({
      firstName: z.string().trim().max(120),
      lastName: z.string().trim().max(120),
      username: z.string().trim().max(120),
    }),
  }),
  z.object({
    action: z.literal('email'),
    email: z.string().trim().email().max(254),
  }),
  z.object({ action: z.literal('activate') }),
  z.object({ action: z.literal('deactivate') }),
  z.object({ action: z.literal('revoke') }),
  z.object({ action: z.literal('delete') }),
  z.object({ action: z.literal('archive') }),
  z.object({ action: z.literal('restore') }),
]);

const errors = {
  UNAUTHENTICATED: [401, 'Vuelve a iniciar sesión.'],
  FORBIDDEN: [403, 'No tienes permiso para administrar cuentas.'],
  ACCOUNT_FORBIDDEN: [403, 'No tienes permiso para administrar cuentas.'],
  ACCOUNT_NOT_FOUND: [
    404,
    'La cuenta ya no existe o no está vinculada a un acceso.',
  ],
  ACCOUNT_SELF: [409, 'No puedes desactivar ni eliminar tu propia cuenta.'],
  ACCOUNT_LAST_ADMIN: [
    409,
    'Debe quedar al menos un superadministrador activo.',
  ],
  ACCOUNT_HAS_HISTORY: [
    409,
    'Esta cuenta tiene actividad o registros asociados. Si está inactiva, puedes archivarla para conservar su historial.',
  ],
  ACCOUNT_MUST_BE_INACTIVE: [409, 'Desactiva la cuenta antes de archivarla.'],
  ACCOUNT_ARCHIVED: [409, 'Restaura la cuenta antes de hacer cambios.'],
  ACCOUNT_ROLE_SUSPENDED: [409, 'El rol Proveedor está suspendido.'],
  ACCOUNT_EMAIL_IN_USE: [409, 'Ese correo ya está asociado a otra cuenta.'],
} as const;

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { supabase, user } = await requireSuperAdminSession(request);
    const id = uuid.safeParse((await context.params).userId);
    const input = actionSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!id.success || !input.success) {
      return NextResponse.json(
        { error: 'Revisa los datos ingresados.' },
        { status: 400 },
      );
    }

    const { action } = input.data;
    if (action === 'email') {
      await updateAdminAccountEmail(
        supabase,
        user.id,
        id.data,
        input.data.email.toLowerCase(),
      );
    } else {
      const values =
        action === 'profile' ? { ...input.data.profile } : undefined;
      await manageAdminAccount(supabase, user.id, id.data, action, values);
    }

    if (action === 'delete') return NextResponse.json({ user: null });
    return NextResponse.json({ user: await getAdminUser(supabase, id.data) });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    const mapped = Object.hasOwn(errors, message)
      ? errors[message as keyof typeof errors]
      : null;
    if (mapped)
      return NextResponse.json({ error: mapped[1] }, { status: mapped[0] });
    console.error('[admin-accounts] Account action failed', error);
    return NextResponse.json(
      {
        error:
          'No se pudo completar el cambio. Revisa el estado de la cuenta e inténtalo de nuevo.',
      },
      { status: 500 },
    );
  }
}
