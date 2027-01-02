import { inventoryAccess } from '@/modules/inventory/domain/access';
import type { NextRequest } from 'next/server';
import { requireWebSession } from '@/services/auth/server-auth.service';
import type { Asset } from '@/app/admin/equipos/_inventory/types';
import type { Group } from '@/app/admin/equipos/_inventory/catalog';

export const preferredRegion = 'pdx1';

function visibleAsset(a: Asset): Asset {
  const last = a.events?.[0];
  return {
    id: a.id,
    site: a.site,
    siteId: a.siteId,
    cat: a.cat,
    type: a.type,
    code: a.code,
    floor: a.floor,
    detail: a.detail,
    brand: a.brand,
    model: a.model,
    state: a.state,
    loc: '',
    version: a.version,
    parent: null,
    parentId: a.parentId,
    events: last
      ? [
          {
            action: last.action,
            date: last.date,
            group: last.group,
            reason: last.reason,
          },
        ]
      : null,
    pending: a.pending,
    extra: a.extra,
  };
}

const headers = { 'Cache-Control': 'private, no-store' };
const fail = (status: number) => new Response(null, { status, headers });

/** El alcance se obtiene del JWT en cada consulta, nunca del navegador. */
export async function POST(req: NextRequest) {
  const session = await requireWebSession(req).catch(() => null);
  if (!session || !inventoryAccess(session.user.role).limited) return fail(403);
  const body = await req.json().catch(() => null);
  if (
    typeof body?.q !== 'string' ||
    body.q.length > 500 ||
    !Array.isArray(body.missing) ||
    body.missing.length > 3 ||
    !body.missing.every(
      (v: unknown) =>
        typeof v === 'string' &&
        ['Sin marca', 'Sin modelo', 'Sin ubicación'].includes(v),
    )
  )
    return fail(400);
  const { data: sites, error } = await session.userSupabase
    .rpc('list_equipment_active_properties')
    .abortSignal(req.signal);
  if (error || !Array.isArray(sites)) return fail(503);
  const allowed = new Set(sites.map(s => s.id));
  const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
  if (body.ids !== undefined) {
    const ids = body.ids;
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > 5000 ||
      !ids.every(id => typeof id === 'string' && uuid.test(id))
    )
      return fail(400);
    const { data, error } = await session.supabase
      .rpc('gema_asset_preflight', { ids })
      .abortSignal(req.signal);
    if (error || !Array.isArray(data)) return fail(503);
    const rows = new Map(data.map(a => [a.id, a]));
    if (ids.some(id => !rows.has(id)) || data.some(a => !allowed.has(a.siteId)))
      return fail(403);
    return Response.json(data.map(visibleAsset), { headers });
  }
  if (
    body.lookup !== undefined &&
    (typeof body.lookup !== 'string' || body.lookup.length > 20000)
  )
    return fail(400);
  const filters = {
    q: body.q,
    missing: body.missing,
    lookup: body.lookup ?? '',
  };
  if (body.keys !== undefined) {
    const { keys, limit, offset } = body;
    if (
      !Array.isArray(keys) ||
      !keys.length ||
      keys.length > 1000 ||
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 1000 ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset > 1000000
    )
      return fail(400);
    if (
      !keys.every(
        k =>
          typeof k?.site === 'string' &&
          allowed.has(k.site) &&
          (k.kind === null ||
            (typeof k.kind === 'string' && uuid.test(k.kind))),
      )
    )
      return fail(403);
    const { data, error } = await session.supabase
      .rpc('gema_inventory_page', {
        filters: {
          ...filters,
          keys: keys.map(k => ({ site: k.site, kind: k.kind })),
          limit,
          offset,
        },
      })
      .abortSignal(req.signal);
    if (error || !Array.isArray(data)) return fail(503);
    return Response.json(
      data.filter(a => allowed.has(a.siteId)).map(visibleAsset),
      { headers },
    );
  }
  if (!allowed.size)
    return Response.json({ groups: [], records: [] }, { headers });
  const result = await session.supabase
    .rpc('gema_inventory_groups', { filters })
    .abortSignal(req.signal);
  if (
    result.error ||
    !Array.isArray(result.data?.groups) ||
    !Array.isArray(result.data?.records)
  )
    return fail(503);
  // La RPC interna también devuelve movimientos. Solo se exponen campos de inventario.
  const groups = result.data.groups
    .filter((g: Group) => allowed.has(g.siteId))
    .map(({ siteId, site, kind, cat, type, count }: Group) => ({
      siteId,
      site,
      kind,
      cat,
      type,
      count,
    }));
  const records = result.data.records
    .filter(
      (a: Asset) =>
        allowed.has(a.siteId) && ['Bajas', 'Programadas'].includes(a.state),
    )
    .map(visibleAsset);
  return Response.json({ groups, records }, { headers });
}
