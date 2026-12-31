import { VrfGroups } from './vrf-groups';
import { RequestStatus } from '@/components/ui/request-status';
import { total, collect, pageOf, type Scope, type Group } from './catalog';
import { useState, useMemo, useEffect, type ReactNode } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Download,
  QrCode,
  X,
  Search,
  Check,
} from 'lucide-react';

import { inventory, type ExportSource } from './export-panel';
import { HistoryPager } from '@/components/admin/history-controls';
import type { Asset } from './types';
import s from './global.module.css';
const isVrf = (type: string) =>
  type.trim().toUpperCase() === 'SISTEMAS VRV/VRF';
const n = (v: number) => v.toLocaleString('es-PE');
const title = (v: string) =>
  v.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
function groups(rows: Group[], k: 'site' | 'type') {
  const map = new Map<string, Group[]>();
  for (const a of rows) {
    const list = map.get(a[k]);
    if (list) list.push(a);
    else map.set(a[k], [a]);
  }
  return [...map].sort((a, b) => total(b[1]) - total(a[1]));
}
export function SiteSelect({
  sites,
  selected,
  change,
}: {
  sites: string[];
  selected: string[];
  change: (a: string[]) => void;
}) {
  const [query, search] = useState('');
  return (
    <details
      className={s.sites}
      onToggle={e => {
        if (!e.currentTarget.open) search('');
      }}
      onBlur={e => {
        if (!e.currentTarget.contains(e.relatedTarget))
          e.currentTarget.open = false;
      }}
      onKeyDown={e => {
        if (e.key === 'Escape') e.currentTarget.open = false;
      }}>
      <summary>
        <span>
          {selected.length === 1
            ? title(selected[0])
            : selected.length
              ? n(selected.length) + ' inmuebles'
              : 'Todos los inmuebles'}
        </span>
        <ChevronDown size={16} />
      </summary>
      <div>
        <label>
          <Search size={16} />
          <input
            placeholder="Buscar inmueble"
            value={query}
            onChange={e => search(e.target.value)}
          />
        </label>
        {selected.length > 0 && (
          <button onClick={() => change([])}>Todos los inmuebles</button>
        )}
        {sites
          .filter(v => v.toLowerCase().includes(query.toLowerCase()))
          .sort((a, b) => a.localeCompare(b, 'es'))
          .map(v => (
            <button
              key={v}
              aria-pressed={selected.includes(v)}
              onClick={() =>
                change(
                  selected.includes(v)
                    ? selected.filter(x => x !== v)
                    : [...selected, v],
                )
              }>
              {title(v)}
              {selected.includes(v) && <Check size={16} />}
            </button>
          ))}
      </div>
    </details>
  );
}

export function Global({
  scope,
  sites,
  action,
  open,
  details,
  exportRows,
  printRows,
}: {
  exportRows: (source: ExportSource) => void;
  printRows: (rows: Asset[]) => void;
  scope: Scope;
  sites: string[];
  action: string;
  open: (a: Asset[]) => void;
  details: (a: Asset) => ReactNode;
}) {
  const rows = scope.groups;
  const [page, go] = useState(0),
    [active, expand] = useState(total(rows) === 1 ? rows[0].type : ''),
    [sub, select] = useState(''),
    [p, move] = useState(0),
    [focus, show] = useState(''),
    [chosen, set] = useState(new Map<string, Asset>()),
    [review, toggle] = useState(false),
    [section, setSection] = useState(0);
  const selected = useMemo(() => [...chosen.values()], [chosen]);
  const [busy, wait] = useState(false),
    [warning, warn] = useState('');
  const types = useMemo(
    () =>
      groups(rows, 'type').map(([name, items]) => ({
        name,
        items,
        parts: new Map(groups(items, 'site')),
      })),
    [rows],
  );
  const [startColumn, setStartColumn] = useState(0);
  const columns =
    sites.length > 1 ? sites.slice(startColumn, startColumn + 4) : [];
  function slide(position: number) {
    setStartColumn(position);
    if (sub) drill(active, sub);
  }
  const size = 10;
  function drill(name: string, site = '') {
    const close = active === name && site === sub;
    expand(close ? '' : name);
    select(close ? '' : site);
    move(0);
    setSection(0);
    show('');
  }
  const selectedSites = new Set(selected.map(a => a.site)).size;
  const target = useMemo(() => {
    const group = types.find(t => t.name === active);
    if (!group || review) return;
    return sub
      ? group.parts.get(sub)
      : sites.length || group.parts.size === 1
        ? group.items
        : undefined;
  }, [types, active, sub, review, sites]);
  const [attempt, retry] = useState(0);
  const [loaded, store] = useState<{
    target: Group[];
    p: number;
    items: Asset[];
    failed?: boolean;
  }>();
  useEffect(() => {
    if (!target || isVrf(active)) return;
    const ctrl = new AbortController();
    pageOf({ ...scope, groups: target }, p * 8, 8, ctrl.signal)
      .then(items => {
        if (!ctrl.signal.aborted) store({ target, p, items });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) store({ target, p, items: [], failed: true });
      });
    return () => ctrl.abort();
  }, [target, p, scope, attempt, active]);
  function check(batch: Asset[] | Group[], label: string) {
    if (!action || !batch.length) return <span />;
    const isGroup = (items: Asset[] | Group[]): items is Group[] =>
      'count' in items[0];
    const amount = isGroup(batch) ? total(batch) : batch.length;
    const matches = isGroup(batch)
      ? selected.filter(a =>
          batch.some(
            g => g.siteId === a.siteId && a.cat === g.cat && a.type === g.type,
          ),
        )
      : batch.filter(a => chosen.has(a.id));
    const some = matches.length > 0,
      all = matches.length === amount;
    return (
      <input
        title={
          'Seleccionar ' + n(amount) + (amount === 1 ? ' activo' : ' activos')
        }
        aria-label={'Seleccionar ' + label}
        type="checkbox"
        checked={all}
        ref={el => {
          if (el) el.indeterminate = some && !all;
        }}
        disabled={busy}
        onChange={async () => {
          const next = new Map(chosen);
          warn('');
          try {
            if (some) matches.forEach(a => next.delete(a.id));
            else {
              if (isGroup(batch)) wait(true);
              const add = isGroup(batch)
                ? await collect({ ...scope, groups: batch })
                : batch;
              add.forEach(a => next.set(a.id, a));
            }
            set(next);
            if (!next.size) {
              toggle(false);
              move(0);
            }
          } catch {
            warn('No se pudo seleccionar el grupo. Actualiza el inventario.');
          } finally {
            wait(false);
          }
        }}
      />
    );
  }
  function assets(arr: Group[] | Asset[], hideSite = false) {
    if (!review && isVrf(active) && target) {
      return (
        <VrfGroups
          key={target[0].siteId}
          groups={target}
          scope={scope}
          manage={sites.length === 1}
          check={check}
          render={(batch, index, changePage) =>
            assetTable(
              batch,
              batch.slice(index * 8, index * 8 + 8),
              batch.length,
              true,
              index,
              changePage,
            )
          }
        />
      );
    }
    const amount = review ? selected.length : total(arr as Group[]);
    const start = Math.min(p, Math.floor((selected.length - 1) / 8)) * 8;
    const data = review
      ? selected.slice(start, start + 8)
      : loaded && loaded.target === target && loaded.p === p
        ? loaded.items
        : undefined;
    if (!data) return <RequestStatus>Cargando activos…</RequestStatus>;
    if (!review && loaded?.failed)
      return (
        <p role="alert">
          No se pudieron consultar los activos.{' '}
          <button
            onClick={() => {
              store(undefined);
              retry(n => n + 1);
            }}>
            Reintentar
          </button>
        </p>
      );
    return assetTable(arr, data, amount, hideSite, p, move);
  }
  function assetTable(
    arr: Group[] | Asset[],
    data: Asset[],
    amount: number,
    hideSite: boolean,
    index: number,
    changePage: (page: number) => void,
  ) {
    return (
      <div className={s.assets}>
        <div className={s.assetHeading}>
          {check(arr, 'grupo de ' + n(amount) + ' activos')}
          <span>Activo</span>
          <span>{hideSite ? 'Ubicación' : 'Inmueble y ubicación'}</span>
          <span>Marca y modelo</span>
        </div>
        {data.map(a => (
          <div key={a.id}>
            <div className={s.record}>
              {check([a], a.code)}
              <button
                aria-expanded={focus === a.id}
                onClick={() => show(focus === a.id ? '' : a.id)}>
                <strong>
                  {a.code}
                  {a.state === 'Programadas' ? (
                    <small>Baja programada</small>
                  ) : (
                    review && <small>{a.type}</small>
                  )}
                </strong>
                <span>
                  {hideSite ? (
                    a.loc || 'Sin ubicación'
                  ) : (
                    <>
                      {title(a.site)}
                      <small>{a.loc || 'Sin ubicación'}</small>
                    </>
                  )}
                </span>
                <span>
                  {a.brand || '—'}
                  <small>{a.model || '—'}</small>
                </span>
                <ChevronRight size={15} />
              </button>
            </div>
            {focus === a.id && details(a)}
          </div>
        ))}
        {amount > 8 && (
          <HistoryPager
            page={Math.min(index, Math.floor((amount - 1) / 8))}
            count={amount}
            size={8}
            label="activos"
            go={changePage}
          />
        )}
      </div>
    );
  }

  return (
    <section className={s.workspace}>
      {warning && <p role="alert">{warning}</p>}{' '}
      {busy && <RequestStatus>Seleccionando activos…</RequestStatus>}
      {selected.length > 0 && (
        <div className={s.batch}>
          <button
            onClick={() => {
              toggle(!review);
              move(0);
              show('');
            }}>
            {review ? 'Volver' : 'Revisar selección'}
            <ChevronRight size={15} />
          </button>
          <span>
            {n(selected.length)} {selected.length === 1 ? 'activo' : 'activos'}{' '}
            · {selectedSites} {selectedSites === 1 ? 'inmueble' : 'inmuebles'}
          </span>
          <button
            onClick={() => exportRows(inventory(selected, 'Vigentes', true))}
            aria-label="Exportar selección"
            title="Exportar selección">
            <Download size={16} /> Exportar
          </button>
          <button
            aria-label="Imprimir QR de la selección"
            onClick={() => printRows(selected)}>
            <QrCode size={16} />
            Imprimir QR
          </button>
          <button onClick={() => open(selected)}>{action}</button>
          <button
            aria-label="Descartar selección"
            onClick={() => {
              set(new Map());
              toggle(false);
              move(0);
            }}>
            <X size={16} />
          </button>
        </div>
      )}
      {review ? (
        assets(selected)
      ) : (
        <div
          className={s.sheet}
          style={{ '--count': columns.length } as React.CSSProperties}
          data-compare={!!columns.length}>
          {sites.length > 4 && (
            <div className={s.columnNav}>
              <span>
                {columns.length === 1 ? 'Inmueble' : 'Inmuebles'}{' '}
                {startColumn + 1}
                {columns.length > 1
                  ? '–' + (startColumn + columns.length)
                  : ''}{' '}
                de {sites.length}
              </span>
              <button
                aria-label="Inmuebles anteriores"
                disabled={!startColumn}
                onClick={() => slide(startColumn - 4)}>
                <ChevronLeft size={16} />
              </button>
              <button
                aria-label="Siguientes inmuebles"
                disabled={startColumn + 4 >= sites.length}
                onClick={() => slide(startColumn + 4)}>
                <ChevronRight size={16} />
              </button>
            </div>
          )}
          <div className={s.heading}>
            <span>Tipo de activo</span>
            {columns.length ? (
              columns.map(v => <span key={v}>{title(v)}</span>)
            ) : (
              <span>Inmuebles</span>
            )}
            <span>
              {sites.length > 4 ? (
                <>
                  {'Total'}
                  <small>{sites.length} inmuebles</small>
                </>
              ) : columns.length ? (
                'Total'
              ) : (
                'Activos'
              )}
            </span>
          </div>
          {types
            .slice(page * size, page * size + size)
            .map(({ name, items, parts }) => {
              const expanded = active === name;
              const single = parts.size === 1;
              const subset =
                sub && active === name ? parts.get(sub) : undefined;
              const start = section * 6;
              return (
                <div key={name}>
                  <div className={s.line} data-active={expanded}>
                    <div>
                      {check(
                        items,
                        sites.length > 4
                          ? name + ' en todos los inmuebles seleccionados'
                          : name,
                      )}
                      <button
                        aria-expanded={expanded}
                        onClick={() => drill(name)}>
                        <ChevronRight size={16} />
                        <span>
                          {name}
                          <small>{items[0].cat}</small>
                        </span>
                      </button>
                    </div>
                    {columns.length ? (
                      columns.map(v =>
                        parts.has(v) ? (
                          <button
                            key={v}
                            aria-label={name + ' en ' + v}
                            aria-pressed={expanded && sub === v}
                            onClick={() => drill(name, v)}>
                            {n(total(parts.get(v)!))}
                          </button>
                        ) : (
                          <span key={v}>—</span>
                        ),
                      )
                    ) : (
                      <button onClick={() => drill(name)}>{parts.size}</button>
                    )}
                    <button
                      aria-label={'Total de ' + name + ' · ' + n(total(items))}
                      onClick={() => drill(name)}>
                      {!columns.length && (
                        <span aria-hidden="true" className={s.scale}>
                          <i
                            style={{
                              width: (100 * total(items)) / total(rows) + '%',
                            }}
                          />
                        </span>
                      )}
                      {n(total(items))}
                    </button>
                  </div>
                  {expanded && (
                    <div className={s.inside}>
                      {(columns.length && (!isVrf(name) || subset)) ||
                      single ? (
                        <>
                          {subset && (
                            <div className={s.context}>
                              <strong>
                                {title(sub)} · {n(total(subset))}
                              </strong>
                              {!single && (
                                <button onClick={() => drill(name)}>
                                  Ver los {n(total(items))} activos
                                </button>
                              )}
                            </div>
                          )}
                          {assets(
                            subset || items,
                            !!subset || sites.length === 1,
                          )}
                        </>
                      ) : (
                        <>
                          {Array.from(parts)
                            .slice(start, start + 6)
                            .map(([site, arr]) => (
                              <div
                                key={site}
                                className={
                                  isVrf(name) && sub === site
                                    ? s.openSite
                                    : undefined
                                }>
                                <div className={s.siteLine}>
                                  {check(arr, site)}
                                  <button
                                    aria-expanded={sub === site}
                                    onClick={() => {
                                      select(sub === site ? '' : site);
                                      move(0);
                                      show('');
                                    }}>
                                    <ChevronRight size={15} />
                                    {title(site)}
                                    <span>
                                      <i
                                        style={{
                                          width:
                                            (total(arr) * 100) /
                                              total(
                                                parts.values().next().value!,
                                              ) +
                                            '%',
                                        }}
                                      />
                                    </span>
                                    <b>{n(total(arr))}</b>
                                  </button>
                                </div>
                                {sub === site && assets(arr, true)}
                              </div>
                            ))}
                          {parts.size > 6 && (
                            <HistoryPager
                              label="inmuebles"
                              count={parts.size}
                              size={6}
                              page={section}
                              go={v => {
                                setSection(v);
                                select('');
                                move(0);
                                show('');
                              }}
                            />
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          {types.length > size && (
            <HistoryPager
              page={page}
              size={size}
              count={types.length}
              label="tipos"
              go={v => {
                go(v);
                drill('');
              }}
            />
          )}
        </div>
      )}
    </section>
  );
}
