import { NextResponse, type NextRequest } from 'next/server';

import { requireWebSession } from '@/services/auth/server-auth.service';

export async function GET(request: NextRequest) {
  try {
    const { user } = await requireWebSession(request);
    return NextResponse.json(
      { user },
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
