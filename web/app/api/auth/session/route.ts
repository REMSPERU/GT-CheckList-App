import { NextResponse, type NextRequest } from 'next/server';

import { requireWebSession } from '@/services/auth/server-auth.service';

// Ejecutar junto al proyecto Supabase (us-west-2) para reducir viajes entre regiones.
export const preferredRegion = 'pdx1';

export async function GET(request: NextRequest) {
  try {
    const start = performance.now();
    const { user, supabase } = await requireWebSession(request);
    const sessionMs = Math.round(performance.now() - start);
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
    const journal =
      user.role === 'SUPERADMIN' &&
      request.nextUrl.searchParams.get('initial') === 'journal'
        ? await supabase
            .rpc('gema_asset_journal', { filters: { size: 12, offset: 0 } })
            .abortSignal(request.signal)
            .then(({ data, error }) => (error ? undefined : data))
        : undefined;
    return NextResponse.json(
      { user, inventory, journal },
      {
        headers: {
          'Cache-Control': 'no-store',
          'Server-Timing': 'session;dur=' + sessionMs,
        },
      },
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

export async function POST(request: NextRequest) {
  const role = (await request.json().catch(() => null))?.role;
  if (!['SUPERADMIN', 'SUPERVISOR', 'AUDITOR'].includes(role))
    return NextResponse.json(null, { status: 400 });
  try {
    const { user } = await requireWebSession(request, role);
    return NextResponse.json(
      { user },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch {
    return NextResponse.json(null, { status: 403 });
  }
}
