import { NextResponse, type NextRequest } from 'next/server';

import { requireWebSession } from '@/services/auth/server-auth.service';

export async function GET(request: NextRequest) {
  try {
    const { user, supabase } = await requireWebSession(request);
    // Solo al entrar directamente al inventario. Si falla el resumen, la pantalla
    // conserva su propia consulta y el estado de la sesión sigue siendo válido.
    const inventory =
      user.role === 'SUPERADMIN' &&
      request.nextUrl.searchParams.get('initial') === 'assets'
        ? await supabase
            .rpc('gema_inventory_groups', { filters: { packed: true } })
            .abortSignal(request.signal)
            .then(({ data, error }) => (error ? undefined : data))
        : undefined;
    return NextResponse.json(
      { user, inventory },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'UNAUTHENTICATED' || message === 'FORBIDDEN') {
      return NextResponse.json(
        { error: 'No autorizado' },
        { status: message === 'UNAUTHENTICATED' ? 401 : 403 },
      );
    }
    console.error('[web-session] Failed to validate session', error);
    return NextResponse.json(
      { error: 'No se pudo comprobar la sesión.' },
      { status: 500 },
    );
  }
}
