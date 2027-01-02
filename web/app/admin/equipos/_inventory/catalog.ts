import { getSupabaseClient } from '@/lib/supabase-browser';
import { locationText } from '@/lib/ubicacion';
export { locationText } from '@/lib/ubicacion';
import type { Asset, InventorySummary } from './types';

export async function headers() {
  const { data } = await getSupabaseClient().auth.getSession();
  return { Authorization: 'Bearer ' + data.session?.access_token };
}
import type { Group, Scope } from '@/modules/inventory/domain/types';
export type { Group, Scope } from '@/modules/inventory/domain/types';
export const total = (groups: Group[]) =>
  groups.reduce((n, g) => n + g.count, 0);
export const withLocation = (a: Asset) => ({
  ...a,
  loc: locationText(a.floor, a.detail),
});
async function query(
  view: 'groups' | 'page',
  filters: object,
  signal?: AbortSignal,
  limited = false,
) {
  const response = await fetch(
    limited
      ? '/api/admin/activos/asignados'
      : '/api/admin/activos?view=' + view,
    {
      method: 'POST',
      headers: { ...(await headers()), 'Content-Type': 'application/json' },
      body: JSON.stringify(filters),
      signal: AbortSignal.any([
        AbortSignal.timeout(30000),
        ...(signal ? [signal] : []),
      ]),
    },
  );
  if (!response.ok) throw Error('No se pudo cargar el inventario.');
  return response;
}

export async function overview(
  q = '',
  missing: string[] = [],
  signal?: AbortSignal,
  lookup = '',
  limited = false,
) {
  const response = await query(
    'groups',
    { q, missing, lookup, packed: true },
    signal,
    limited,
  );
  if (limited) {
    const { groups, records }: { groups: Group[]; records: Asset[] } =
      await response.json();
    return { groups, records: records.map(withLocation), actor: '' };
  }
  return unpackSummary(
    await response.json(),
    decodeURIComponent(response.headers.get('x-inventory-actor') || ''),
  );
}

export function unpackSummary(
  { groups, records }: InventorySummary,
  actor: string,
) {
  const rows: Group[] = groups.counts.map(([siteId, kind, count]) => {
    const names = groups.types?.[kind ?? ''];
    const site = groups.sites?.[siteId];
    if (!names || site === undefined)
      throw Error('Resumen de inventario incompleto.');
    return { siteId, kind, count, site, cat: names[0], type: names[1] };
  });
  return { groups: rows, records: records.map(withLocation), actor };
}

type ShortRow = [
  number,
  string,
  string,
  string | null,
  string | null,
  string | null,
  string | null,
];
export async function pageOf(
  { groups, q, missing, lookup, limited }: Scope,
  offset: number,
  limit: number,
  signal?: AbortSignal,
  previous?: Asset,
) {
  if (!groups.length) return [];
  const keys = groups.map(g => ({ site: g.siteId, kind: g.kind }));
  const response = await query(
    'page',
    {
      q,
      missing,
      lookup,
      keys,
      offset,
      limit,
      packed: true,
      after: previous ? { id: previous.id, code: previous.code } : undefined,
    },
    signal,
    limited,
  );
  const assets: (Asset | ShortRow)[] = await response.json();
  return assets.map(row => {
    if (!Array.isArray(row)) return withLocation(row);
    const [index, id, code, floor, detail, brand, model] = row;
    const { siteId, site, cat, type } = groups[index];
    return withLocation({
      siteId,
      site,
      cat,
      type,
      id,
      code,
      floor,
      detail,
      brand,
      model,
      state: 'Vigentes',
      events: null,
      parent: null,
      parentId: null,
      version: null,
      pending: 0,
      extra: 0,
      loc: '',
    });
  });
}

// Solo materializar la selección completa para operaciones masivas explícitas.
export async function collect(
  scope: Scope,
  signal?: AbortSignal,
  onProgress?: (count: number) => void,
) {
  const n = total(scope.groups),
    result: Asset[] = [];
  // Continuar después del último código e ID evita recorrer todas las páginas previas.
  const batchSize = scope.limited ? 1000 : 5000;
  for (let offset = 0; offset < n; offset += batchSize) {
    const part = await pageOf(
      scope,
      scope.limited ? offset : 0,
      batchSize,
      signal,
      scope.limited ? undefined : result.at(-1),
    );
    result.push(...part);
    onProgress?.(result.length);
    if (part.length !== Math.min(n - offset, batchSize)) break;
  }
  if (result.length !== n || new Set(result.map(a => a.id)).size !== n)
    throw Error('El inventario cambió. Actualiza la lista.');
  return result;
}

export async function preflight(
  ids: string[],
  signal: AbortSignal,
  limited = false,
) {
  if (limited) {
    const response = await query(
      'page',
      { ids, q: '', missing: [] },
      signal,
      true,
    );
    const rows: Asset[] = await response.json();
    return rows.map(withLocation);
  }
  const response = await fetch('/api/admin/activos', {
    method: 'POST',
    signal,
    headers: { ...(await headers()), 'Content-Type': 'application/json' },
    body: JSON.stringify(ids),
  });
  if (!response.ok)
    throw Error('No se pudieron consultar los activos. Vuelve a intentarlo.');
  const rows: Asset[] = await response.json();
  return rows.map(withLocation);
}

// Cargar las dependencias al iniciar el movimiento. Nunca enviar los valores del listado.
export async function prepareMovement(
  list: Asset[],
  signal: AbortSignal,
  limited = false,
) {
  const selected = new Map(list.map(a => [a.id, a]));
  const snapshot = await preflight([...selected.keys()], signal, limited);
  const changed =
    'Los activos cambiaron. Actualiza el inventario antes de continuar.';
  const fresh = new Map(snapshot.map(item => [item.id, item]));
  for (const a of list) {
    const row = fresh.get(a.id);
    if (
      !row ||
      row.state !== a.state ||
      row.parentId !== a.parentId ||
      row.siteId !== a.siteId ||
      row.type !== a.type ||
      row.floor !== a.floor ||
      row.detail !== a.detail ||
      row.code !== a.code ||
      row.events?.[0]?.group !== a.events?.[0]?.group
    )
      throw Error(changed);
  }
  const parents = list.flatMap(a =>
    a.parentId && !selected.has(a.parentId) ? [a.parentId] : [],
  );
  if (!limited && parents.length) {
    const extra = await preflight([...new Set(parents)], signal);
    snapshot.push(...extra.filter(a => parents.includes(a.id)));
  }
  return {
    inventory: snapshot,
    selected: snapshot.filter(a => selected.has(a.id)),
  };
}
