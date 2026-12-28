import type { NextRequest } from 'next/server';
import { requireSuperAdminSession } from '@/services/auth/server-auth.service';

async function authorize(req: NextRequest) {
  return requireSuperAdminSession(req).catch(() => null);
}

export async function GET(req: NextRequest) {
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
