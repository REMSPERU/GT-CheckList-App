import { NextResponse, type NextRequest } from 'next/server';

import { listAdminAccountHistory } from '@/services/admin/users.service';
import { requireSuperAdminSession } from '@/services/auth/server-auth.service';

export async function GET(request: NextRequest) {
  try {
    const { supabase } = await requireSuperAdminSession(request);
    return NextResponse.json({
      history: await listAdminAccountHistory(supabase),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'UNAUTHENTICATED' || message === 'FORBIDDEN') {
      return NextResponse.json(
        { error: 'No autorizado' },
        { status: message === 'UNAUTHENTICATED' ? 401 : 403 },
      );
    }
    console.error('[admin-accounts] Failed to load account history', error);
    return NextResponse.json(
      { error: 'No se pudo cargar el historial de cuentas.' },
      { status: 500 },
    );
  }
}
