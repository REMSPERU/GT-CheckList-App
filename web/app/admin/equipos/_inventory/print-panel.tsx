import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ListFilter,
  ListChecks,
} from 'lucide-react';
import Link from 'next/link';
import { AssetSelector, useExportSelection } from './export-selection';
import { headers } from './export-panel';
import type { Asset } from './types';
import { locationText } from './replacement';
import s from './print-panel.module.css';

const n = (count: number) => count.toLocaleString('es-PE');
const key = 'gema:qr-origin';
interface Scope {
  channel?: string;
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
    codes.add(value);
    sites.add(row.site);
    types.add(row.type);
  }
  return {
    marked,
    count: rows.length,
    ids: rows
      .filter(
        a => code(a) && code(a) !== 'SIN CÓDIGO' && !duplicates.has(code(a)),
      )
      .map(a => a.id),
    site: sites.size === 1 ? rows[0].site : n(sites.size) + ' inmuebles',
    type: types.size === 1 ? rows[0].type : n(types.size) + ' tipos de activo',
  };
}

export function openPrintTab(
  rows: Asset[],
  marked: boolean,
  inventory: Asset[],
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
    if (inventory.length && typeof BroadcastChannel !== 'undefined') {
      // Compartir una sola vez con la pestaña que acaba de abrirse.
      source.channel = crypto.randomUUID();
      const channel = new BroadcastChannel(source.channel);
      const timer = window.setTimeout(() => channel.close(), 180000);
      channel.onmessage = () => {
        clearTimeout(timer);
        channel.postMessage(
          inventory
            .filter(a => a.state !== 'Bajas')
            .map(({ id, site, siteId, cat, type, code, loc }) => ({
              id,
              site,
              siteId,
              cat,
              type,
              code,
              loc,
            })),
        );
        channel.close();
      };
    }
    tab.sessionStorage.setItem(key, JSON.stringify(source));
    tab.location.replace('/admin/equipos/qr?origen=activos');
  } catch {
    tab.close();
    notify('No se pudo abrir la selección de activos.');
  }
}

const empty: Asset[] = [];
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
  const raw = useSyncExternalStore(subscribe, readSource, () => undefined);
  const origin = useMemo(() => parseSource(raw), [raw]);
  const [rows, store] = useState<Asset[]>();
  const [manualMode, choose] = useState(false);
  const custom = manualMode || origin === null;
  const [error, warn] = useState(false);
  const [retry, refresh] = useState(0);
  const [omit, skip] = useState<Scope>();
  const scope = useExportSelection(rows ?? empty);
  const manual = useMemo(() => summarize(scope.chosen), [scope.chosen]);
  useEffect(() => {
    if (!custom || rows) return;
    const ctrl = new AbortController();
    async function getRows() {
      const res = await fetch('/api/admin/activos', {
        headers: await headers(),
        signal: ctrl.signal,
      });
      if (!res.ok) throw Error();
      const assets: Asset[] = await res.json();
      if (ctrl.signal.aborted) return;
      store(
        assets
          .filter(a => a.state === 'Vigentes' || a.state === 'Programadas')
          .map(a => ({ ...a, loc: locationText(a.floor, a.detail) }))
          .sort((a, b) => a.code.localeCompare(b.code)),
      );
    }
    const fetchInventory = () =>
      getRows().catch(() => {
        if (!ctrl.signal.aborted) warn(true);
      });
    if (!origin?.channel || retry || typeof BroadcastChannel === 'undefined') {
      fetchInventory();
      return () => ctrl.abort();
    }
    const channel = new BroadcastChannel(origin.channel);
    const timer = window.setTimeout(() => {
      channel.close();
      fetchInventory();
    }, 1200);
    channel.onmessage = event => {
      if (!Array.isArray(event.data)) return;
      clearTimeout(timer);
      channel.close();
      if (!ctrl.signal.aborted) store(event.data);
    };
    channel.postMessage('inventory');
    return () => {
      ctrl.abort();
      clearTimeout(timer);
      channel.close();
    };
  }, [custom, rows, retry, origin]);
  const source = custom ? manual : origin;
  const count = source?.ids.length ?? 0;
  const excluded = (source?.count ?? 0) - count;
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
              <button aria-pressed={!custom} onClick={() => choose(false)}>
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
            <button aria-pressed={custom} onClick={() => choose(true)}>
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
              disabled={!count || (!!excluded && omit !== source)}
              onClick={() => {
                if (source) preview(source.ids);
              }}>
              Vista previa <ArrowRight size={16} />
            </button>
          </footer>
        </section>
      )}
    </main>
  );
}
