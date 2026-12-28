import { useState, useMemo, type ReactNode } from 'react';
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
const n = (v: number) => v.toLocaleString('es-PE');
const title = (v: string) =>
  v.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
function groups(rows: Asset[], k: 'site' | 'type') {
  const map = new Map<string, Asset[]>();
  for (const a of rows) {
    const list = map.get(a[k]);
    if (list) list.push(a);
    else map.set(a[k], [a]);
  }
  return [...map].sort((a, b) => b[1].length - a[1].length);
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
  rows,
  sites,
  action,
  open,
  details,
  exportRows,
  printRows,
}: {
  exportRows: (source: ExportSource) => void;
  printRows: (rows: Asset[]) => void;
  rows: Asset[];
  sites: string[];
  action: string;
  open: (a: Asset[]) => void;
  details: (a: Asset) => ReactNode;
}) {
  const [page, go] = useState(0),
    [active, expand] = useState(rows.length === 1 ? rows[0].type : ''),
    [sub, select] = useState(''),
    [p, move] = useState(0),
    [focus, show] = useState(''),
    [chosen, set] = useState(new Set<string>()),
    [review, toggle] = useState(false),
    [section, setSection] = useState(0);
  const selected = useMemo(
    () => rows.filter(a => chosen.has(a.id)),
    [rows, chosen],
  );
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
  function check(batch: Asset[], label: string) {
    if (!action) return <span />;
    const some = batch.some(a => chosen.has(a.id)),
      all = batch.every(a => chosen.has(a.id));
    return (
      <input
        title={
          'Seleccionar ' +
          n(batch.length) +
          (batch.length === 1 ? ' activo' : ' activos')
        }
        aria-label={'Seleccionar ' + label}
        type="checkbox"
        checked={all}
        ref={el => {
          if (el) el.indeterminate = some && !all;
        }}
        onChange={() => {
          const next = new Set(chosen);
          for (const a of batch) {
            if (some) next.delete(a.id);
            else next.add(a.id);
          }
          set(next);
          if (!next.size) {
            toggle(false);
            move(0);
          }
        }}
      />
    );
  }
  function assets(arr: Asset[], hideSite = false) {
    const data = arr.slice(
      Math.min(p, Math.floor((arr.length - 1) / 8)) * 8,
      Math.min(p, Math.floor((arr.length - 1) / 8)) * 8 + 8,
    );
    return (
      <div className={s.assets}>
        <div className={s.assetHeading}>
          {check(arr, 'grupo de ' + n(arr.length) + ' activos')}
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
        {arr.length > 8 && (
          <HistoryPager
            page={Math.min(p, Math.floor((arr.length - 1) / 8))}
            count={arr.length}
            size={8}
            label="activos"
            go={move}
          />
        )}
      </div>
    );
  }

  return (
    <section className={s.workspace}>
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
              set(new Set());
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
                            {n(parts.get(v)!.length)}
                          </button>
                        ) : (
                          <span key={v}>—</span>
                        ),
                      )
                    ) : (
                      <button onClick={() => drill(name)}>{parts.size}</button>
                    )}
                    <button
                      aria-label={'Total de ' + name + ' · ' + n(items.length)}
                      onClick={() => drill(name)}>
                      {!columns.length && (
                        <span aria-hidden="true" className={s.scale}>
                          <i
                            style={{
                              width: (100 * items.length) / rows.length + '%',
                            }}
                          />
                        </span>
                      )}
                      {n(items.length)}
                    </button>
                  </div>
                  {expanded && (
                    <div className={s.inside}>
                      {columns.length || single ? (
                        <>
                          {subset && (
                            <div className={s.context}>
                              <strong>
                                {title(sub)} · {n(subset.length)}
                              </strong>
                              {!single && (
                                <button onClick={() => drill(name)}>
                                  Ver los {n(items.length)} activos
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
                              <div key={site}>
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
                                            (arr.length * 100) /
                                              (parts.values().next().value
                                                ?.length || 1) +
                                            '%',
                                        }}
                                      />
                                    </span>
                                    <b>{n(arr.length)}</b>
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
