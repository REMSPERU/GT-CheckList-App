import { getSupabaseClient } from '@/lib/supabase-browser';
import { formatUbicacion } from '@/lib/ubicacion';
import { levelsFor } from '../nuevo/_form/inventory';
import type { Asset, Data } from './studio';
export type Row = Asset & { kind: string; detail: string | null };
export type State = Omit<Data, 'units' | 'levels'> & {
  units: Row[];
  floor: number | null;
  basement: number | null;
};
export async function request(p: string, cmd?: unknown) {
  const { data, error } = await getSupabaseClient().rpc('gema_vrf', {
    p,
    cmd: cmd ?? null,
  });
  if (error) throw Error(error.message);
  return parseState(p, data as State);
}
export function parseState(p: string, state: State) {
  const units = state.units.map(a => ({
    ...a,
    code: a.code || '',
    brand: a.brand || '',
    model: a.model === 'Modelo' ? '' : a.model || '',
    voltage: a.voltage ? a.voltage + ' V' : '',
    out: a.kind === 'condensador',
    place: [formatUbicacion(a.place), a.detail].filter(Boolean).join(' · '),
  }));
  const supported = (a: Row) =>
    ['condensador', 'evaporador_interior'].includes(a.kind);
  return {
    ...state,
    site: p,
    levels: levelsFor(
      state,
      state.units.map(a => ({ ubicacion: a.place })),
    ),
    units: units.filter(supported),
    others: units.filter(a => !supported(a)),
  };
}
