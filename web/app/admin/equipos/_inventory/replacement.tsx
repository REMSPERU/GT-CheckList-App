import { RequestStatus } from '@/components/ui/request-status';
import { locationText, overview, collect } from './catalog';
import { useState, useMemo, useEffect } from 'react';
import { Search, Plus, ChevronRight, ChevronLeft } from 'lucide-react';
import { UBICACION_OPTIONS } from '@/lib/ubicacion';
import type { Asset } from './types';
import s from './retirement.module.css';
const clean = (x: string) =>
  x
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
export function Replacement({
  target,
  exclude,
  choices,
  done,
  back,
}: {
  target: Asset;
  exclude: Asset[];
  choices: Record<string, Asset>;
  done: (a?: Asset) => void;
  back: () => void;
}) {
  const [create, setCreate] = useState(false),
    [query, search] = useState(''),
    [code, input] = useState(''),
    [floor, place] = useState(target.floor || ''),
    [detail, describe] = useState(target.detail || ''),
    [limit, more] = useState(8);
  const [inventory, store] = useState<Asset[]>([]);
  const [status, loading] = useState<string | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    overview('', [], ctrl.signal)
      .then(async ({ groups, records }) => {
        const items = await collect(
          {
            groups: groups.filter(g => g.siteId === target.siteId),
            q: '',
            missing: [],
          },
          ctrl.signal,
        );
        if (ctrl.signal.aborted) return;
        store([...items, ...records.filter(a => a.state === 'Bajas')]);
        loading('');
      })
      .catch(() => {
        if (!ctrl.signal.aborted) loading('No se pudieron cargar los activos.');
      });
    return () => ctrl.abort();
  }, [target.siteId]);
  const normalized = code.trim().toUpperCase();
  const taken =
    !!normalized &&
    (inventory.some(a => clean(a.code) === clean(normalized)) ||
      Object.values(choices).some(a => clean(a.code) === clean(normalized)));
  const options = useMemo(() => {
    const skip = new Set([
      ...exclude.map(a => a.id),
      ...Object.values(choices).map(a => a.id),
    ]);
    for (const a of inventory) {
      const id = a.events?.[0]?.replacement?.id;
      if (id && a.state !== 'Vigentes') skip.add(id);
    }
    return inventory
      .filter(
        a =>
          a.siteId === target.siteId &&
          a.state === 'Vigentes' &&
          !skip.has(a.id) &&
          a.id !== target.parentId &&
          !a.parentId,
      )
      .sort(
        (a, b) =>
          Number(b.type === target.type) - Number(a.type === target.type) ||
          Number(b.loc === target.loc) - Number(a.loc === target.loc) ||
          a.code.localeCompare(b.code),
      );
  }, [target, inventory, exclude, choices]);
  const results = options.filter(
    a =>
      !query ||
      clean([a.code, a.type, a.loc, a.brand, a.model].join(' ')).includes(
        clean(query),
      ),
  );
  return (
    <div
      className={s.replace}
      onKeyDown={e => {
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement)
          e.preventDefault();
      }}>
      <button
        type="button"
        onClick={() => (create ? setCreate(false) : back())}>
        <ChevronLeft size={15} />
        Volver
      </button>
      <div className={s.scope}>
        <strong>{target.code}</strong>
        <span>
          {target.type} · {target.site}
        </span>
        <span>{target.loc || 'Sin ubicación'}</span>
      </div>
      {create ? (
        <div className={s.fields}>
          <label>
            Código del nuevo activo
            <input
              value={code}
              placeholder="Código único"
              onChange={e => input(e.target.value)}
            />
          </label>
          {taken && <small role="alert">Ese código ya está registrado.</small>}
          <label>
            Ubicación
            <select value={floor} onChange={e => place(e.target.value)}>
              <option value="">Sin ubicación</option>
              {floor && !UBICACION_OPTIONS.some(a => a.value === floor) && (
                <option value={floor}>{locationText(floor, null)}</option>
              )}
              {UBICACION_OPTIONS.map(a => (
                <option value={a.value} key={a.value}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Detalle de ubicación
            <input value={detail} onChange={e => describe(e.target.value)} />
          </label>
          <button
            className={s.create}
            type="button"
            disabled={!normalized || taken}
            onClick={() =>
              done({
                ...target,
                id: 'new:' + crypto.randomUUID(),
                code: normalized,
                floor,
                detail,
                loc: locationText(floor, detail),
                brand: null,
                model: null,
                events: null,
                pending: 0,
                extra: 0,
              })
            }>
            Crear y vincular
          </button>
        </div>
      ) : (
        <>
          <label>
            <Search size={16} />
            <input
              placeholder="Buscar por código, tipo o ubicación"
              value={query}
              onChange={e => {
                search(e.target.value);
                more(8);
              }}
            />
          </label>
          <div className={s.commands}>
            <button type="button" onClick={() => setCreate(true)}>
              <Plus size={15} />
              Crear activo
            </button>
            <button type="button" onClick={() => done()}>
              Sin reemplazo
            </button>
          </div>
          <div className={s.matches}>
            {results.slice(0, limit).map(a => (
              <button type="button" key={a.id} onClick={() => done(a)}>
                <span>
                  <b>{a.code}</b>
                  <small>{a.type}</small>
                </span>
                <span>{a.loc || 'Sin ubicación'}</span>
                <ChevronRight size={15} />
              </button>
            ))}
          </div>
          {status === null ? (
            <RequestStatus>Cargando activos…</RequestStatus>
          ) : status ? (
            <small role="status">{status}</small>
          ) : (
            !results.length && (
              <small>Sin coincidencias en este inmueble.</small>
            )
          )}
          {limit < results.length && (
            <button type="button" onClick={() => more(limit + 20)}>
              Ver más
            </button>
          )}
        </>
      )}
    </div>
  );
}
