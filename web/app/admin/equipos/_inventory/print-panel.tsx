import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ListFilter,
  ListChecks,
} from 'lucide-react';
import Link from 'next/link';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { AssetSelector, useExportSelection } from './export-selection';
import {
  collect,
  overview,
  total,
  type Scope as InventoryScope,
} from './catalog';
import type { Asset } from './types';

import s from './print-panel.module.css';

const n = (count: number) => count.toLocaleString('es-PE');
const key = 'gema:qr-origin';
interface Scope {
  filter?: InventoryScope;
  ids: string[];
  count: number;
  site: string;
  type: string;
  marked: boolean;
}
function summarize(rows: Asset[], marked = false): Scope {
  const codes = new Set<string>(),
    duplicates = new Set<string>();
  const code = (a: Asset) => a.code?.trim().toUpperCase();
  const sites = new Set<string>(),
    types = new Set<string>();
  for (const row of rows) {
    const value = code(row);
    if (codes.has(value)) duplicates.add(value);
    else codes.add(value);
    sites.add(row.site);
    types.add(row.type);
  }
  const ids: string[] = [];
  for (const row of rows) {
    const value = code(row);
    if (value && value !== 'SIN CÓDIGO' && !duplicates.has(value))
      ids.push(row.id);
  }
  return {
    marked,
    count: rows.length,
    ids,
    site: sites.size === 1 ? rows[0].site : n(sites.size) + ' inmuebles',
    type: types.size === 1 ? rows[0].type : n(types.size) + ' tipos de activo',
  };
}

export function openPrintTab(
  rows: Asset[],
  marked: boolean,
  filter: InventoryScope | undefined,
  notify: (message: string) => void,
) {
  const tab = window.open('about:blank', '_blank');
  if (!tab) {
    notify('Permite abrir Imprimir QR en otra pestaña.');
    return;
  }
  try {
    tab.opener = null;
    const source = summarize(rows, marked);
    if (filter) {
      source.filter = filter;
      source.count = total(filter.groups);
      const sites = new Set(filter.groups.map(g => g.site)),
        types = new Set(filter.groups.map(g => g.type));
      source.site =
        sites.size === 1 ? filter.groups[0].site : n(sites.size) + ' inmuebles';
      source.type =
        types.size === 1
          ? filter.groups[0].type
          : n(types.size) + ' tipos de activo';
    }
    tab.sessionStorage.setItem(key, JSON.stringify(source));
    tab.location.replace('/admin/equipos/qr?origen=activos');
  } catch {
    tab.close();
    notify('No se pudo abrir la selección de activos.');
  }
}

// The source selection is a snapshot owned by this tab.
const subscribe = () => () => {};
function readSource() {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
function parseSource(raw: string | null | undefined) {
  if (raw === undefined) return undefined;
  try {
    const initial: Scope | null = JSON.parse(raw ?? 'null');
    if (initial?.count && Array.isArray(initial.ids)) return initial;
  } catch {}
  return null;
}
export function PrintPanel({ preview }: { preview: (ids: string[]) => void }) {
  const auditor = useAdminSession().user?.role === 'AUDITOR';
  // La lista original puede contener miles de IDs. Leerla una sola vez por pestaña.
  const ready = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const origin = useMemo(
    () => (ready ? parseSource(readSource()) : undefined),
    [ready],
  );
  const [rows, store] = useState<InventoryScope>();
  const [manualMode, choose] = useState(false);
  const custom = manualMode || origin === null;
  const [error, warn] = useState(false);
  const [retry, refresh] = useState(0);
  const [omit, skip] = useState<Scope>();
  const scope = useExportSelection(undefined, custom ? rows : undefined);
  const manual = useMemo(() => summarize(scope.chosen), [scope.chosen]);
  const [resolved, resolve] = useState<Scope>();
  const [busy, wait] = useState(false);
  useEffect(() => {
    if (!custom || rows) return;
    const ctrl = new AbortController();
    overview('', [], ctrl.signal, '', auditor)
      .then(({ groups }) => {
        if (!ctrl.signal.aborted)
          store({ groups, q: '', missing: [], auditor });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) warn(true);
      });
    return () => ctrl.abort();
  }, [custom, rows, retry, auditor]);
  const source = custom ? manual : (resolved ?? origin);
  const count = source?.filter ? source.count : (source?.ids.length ?? 0);
  const excluded = (source?.count ?? 0) - count;
  async function proceed() {
    if (!source || busy) return;
    if (!source.filter) {
      preview(source.ids);
      return;
    }
    wait(true);
    warn(false);
    try {
      const list = summarize(await collect(source.filter));
      resolve(list);
      if (list.count === list.ids.length) preview(list.ids);
    } catch {
      warn(true);
    } finally {
      wait(false);
    }
  }
  return (
    <main className={s.root}>
      <header>
        <Link href="/admin/equipos">
          <ChevronLeft size={15} />
          Activos
        </Link>
        <h1>Imprimir QR</h1>
      </header>
      {origin === undefined ? (
        <p role="status">Preparando la lista…</p>
      ) : (
        <section className={s.panel}>
          <h2>¿Qué activos quieres imprimir?</h2>
          <div className={s.choices}>
            {origin && (
              <button
                disabled={busy}
                aria-pressed={!custom}
                onClick={() => choose(false)}>
                <ListChecks size={20} />
                <span>
                  <b>
                    {origin.marked ? 'Selección actual' : 'Lista actual'} ·{' '}
                    {n(origin.count)}
                  </b>
                  <small>
                    {origin.site} · {origin.type}
                  </small>
                </span>
                {!custom && <Check size={17} />}
              </button>
            )}
            <button
              disabled={busy}
              aria-pressed={custom}
              onClick={() => choose(true)}>
              <ListFilter size={19} />
              <span>
                <b>Elegir activos</b>
                <small>Por inmueble, tipo o activo</small>
              </span>
              {custom && <Check size={17} />}
            </button>
          </div>
          {custom &&
            (rows ? (
              <AssetSelector state={scope} />
            ) : error ? (
              <div role="alert">
                No se pudo cargar el inventario.{' '}
                <button
                  onClick={() => {
                    warn(false);
                    refresh(v => v + 1);
                  }}>
                  Reintentar
                </button>
              </div>
            ) : (
              <p role="status">Cargando activos…</p>
            ))}
          {!custom && error && (
            <p role="alert">
              No se pudo obtener la lista. Actualiza el inventario.
            </p>
          )}
          {!!excluded && (
            <label className={s.conflict}>
              <input
                type="checkbox"
                checked={omit === source}
                disabled={!count}
                onChange={e =>
                  skip(e.target.checked && source ? source : undefined)
                }
              />
              Omitir {n(excluded)} {excluded === 1 ? 'activo' : 'activos'} sin
              código o con código repetido
            </label>
          )}
          <footer>
            <span role="status">
              <b>{n(count)}</b> {count === 1 ? 'etiqueta' : 'etiquetas'}
              {count > 100 && ' · ' + n(Math.ceil(count / 100)) + ' lotes'}
            </span>
            <button
              disabled={busy || !count || (!!excluded && omit !== source)}
              onClick={proceed}>
              Vista previa <ArrowRight size={16} />
            </button>
          </footer>
        </section>
      )}
    </main>
  );
}
