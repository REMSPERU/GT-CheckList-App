import type { NextRequest } from 'next/server';
import {
  createServerSupabaseClient,
  requireSuperAdminSession,
} from '@/services/auth/server-auth.service';

// Ejecutar junto al proyecto Supabase (us-west-2) para reducir viajes entre regiones.
export const preferredRegion = 'pdx1';

async function authorize(req: NextRequest) {
  return requireSuperAdminSession(req).catch(() => null);
}

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  if (
    params.has('journal') &&
    !params.get('asset') &&
    params.get('size') === '12'
  ) {
    // La RPC comprueba el JWT del usuario, la sesión activa y el rol en cada lectura.
    const auth = req.headers.get('authorization');
    if (!auth?.startsWith('Bearer '))
      return new Response(null, { status: 403 });
    const t = performance.now();
    const { data, error } = await createServerSupabaseClient(auth.slice(7))
      .rpc('gema_web_asset_activity', {
        ref: null,
        filters: Object.fromEntries(params),
      })
      .abortSignal(req.signal);
    if (error || !data?.journal)
      return new Response(null, {
        status: error?.code === '42501' ? 403 : 503,
      });
    return Response.json(data.journal, {
      headers: {
        'Cache-Control': 'private, no-store',
        'Server-Timing': 'journal;dur=' + Math.round(performance.now() - t),
      },
    });
  }
  const session = await authorize(req);
  if (!session) return new Response(null, { status: 403 });
  const { supabase, user } = session;
  const evidence = req.nextUrl.searchParams.get('evidence');

  const asset = req.nextUrl.searchParams.get('asset');
  const headers = { 'Cache-Control': 'private, no-store' };
  if (evidence) {
    const { data, error } = await supabase.rpc('gema_asset_evidence', {
      ref: evidence,
    });
    if (error || !data) return new Response(null, { status: 404 });
    return new Response(
      new Blob([new Uint8Array(Buffer.from(data, 'base64'))]).stream(),
      {
        headers: {
          ...headers,
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': 'attachment',
          'X-Content-Type-Options': 'nosniff',
        },
      },
    );
  }
  if (req.nextUrl.searchParams.has('journal')) {
    const filters = Object.fromEntries(req.nextUrl.searchParams);
    const { data, error } = await supabase.rpc('gema_asset_journal', {
      filters,
    });
    if (error) return new Response(null, { status: 503 });
    return new Response(new Blob([JSON.stringify(data)]).stream(), {
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
  }
  if (asset) {
    const { data, error } = await supabase.rpc('gema_asset_link', {
      ref: asset,
    });
    if (error) return new Response(null, { status: 503 });
    return Response.json(data, { headers });
  }
  if (req.nextUrl.searchParams.has('catalog')) {
    const { data, error } = await supabase
      .rpc('gema_asset_catalog')
      .abortSignal(req.signal);
    if (error || !Array.isArray(data))
      return new Response(null, { status: 503 });
    const actor =
      [user.first_name, user.last_name].filter(Boolean).join(' ') || user.email;
    return new Response(new Blob([JSON.stringify(data)]).stream(), {
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        'X-Inventory-Actor': encodeURIComponent(actor),
      },
    });
  }
  // Rangos disjuntos sobre la clave primaria. Evitan duplicar o saltar filas al cambiar el inventario.
  async function block(n: number) {
    const { data, error } = await supabase
      .rpc('gema_asset_inventory', {
        first_id: (n * 2).toString(16) + '0000000-0000-0000-0000-000000000000',
        last_id:
          (n * 2 + 1).toString(16) + 'fffffff-ffff-ffff-ffff-ffffffffffff',
      })
      .abortSignal(req.signal);
    if (error || !Array.isArray(data))
      throw Error('No se pudo cargar el inventario.');
    return data;
  }
  const data: unknown[] = [];
  try {
    for (let i = 0; i < 8; i += 2) {
      const parts = await Promise.all([block(i), block(i + 1)]);
      for (const part of parts) for (const row of part) data.push(row);
    }
  } catch {
    return new Response(null, { status: 503 });
  }
  const actor =
    [user.first_name, user.last_name].filter(Boolean).join(' ') || user.email;
  return new Response(new Blob([JSON.stringify(data)]).stream(), {
    headers: {
      ...headers,
      'Content-Type': 'application/json',
      'X-Inventory-Actor': encodeURIComponent(actor),
    },
  });
}

// Validar la sesión también al abrir el formulario, aunque la lista ya esté cargada.
export async function POST(req: NextRequest) {
  const session = await authorize(req);
  if (!session) return new Response(null, { status: 403 });
  const view = req.nextUrl.searchParams.get('view');
  if (view === 'groups' || view === 'page') {
    const filters = await req.json().catch(() => null);
    if (
      !filters ||
      typeof filters.q !== 'string' ||
      !Array.isArray(filters.missing) ||
      (view === 'page' &&
        (!Array.isArray(filters.keys) ||
          !filters.keys.length ||
          !Number.isSafeInteger(filters.offset) ||
          filters.offset < 0 ||
          !Number.isSafeInteger(filters.limit) ||
          filters.limit < 1 ||
          filters.limit > (filters.packed === true ? 5000 : 1000)))
    ) {
      return new Response(null, { status: 400 });
    }
    const { supabase, user } = session;
    const { data, error } = await supabase
      .rpc(
        view === 'groups' ? 'gema_inventory_groups' : 'gema_inventory_page',
        { filters },
      )
      .abortSignal(req.signal);
    if (error || !data) return new Response(null, { status: 503 });
    const actor =
      [user.first_name, user.last_name].filter(Boolean).join(' ') || user.email;
    return Response.json(data, {
      headers: {
        'Cache-Control': 'private, no-store',
        'X-Inventory-Actor': encodeURIComponent(actor),
      },
    });
  }
  const ids: unknown = await req.json().catch(() => null);
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    !ids.every(
      id =>
        typeof id === 'string' &&
        /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id),
    )
  ) {
    return new Response(null, { status: 400 });
  }
  const { data, error } = await session.supabase
    .rpc('gema_asset_preflight', { ids })
    .abortSignal(req.signal);
  if (error || !Array.isArray(data)) return new Response(null, { status: 503 });
  return new Response(new Blob([JSON.stringify(data)]).stream(), {
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Type': 'application/json',
    },
  });
}
