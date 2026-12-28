import { useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { Asset } from './types';
import s from './export-selection.module.css';

const clean = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
const n = (v: number) => v.toLocaleString('es-PE');
const typeKey = (a: Asset) => a.cat + '\0' + a.type;
const empty: Asset[] = [];
interface Option {
  id: string;
  name: string;
  category: string;
  count: number;
}
function groups(rows: Asset[], site: boolean, keep: Set<string>, all: Asset[]) {
  const items = new Map<string, Option>();
  for (const a of rows) {
    const id = site ? a.siteId : typeKey(a);
    const item = items.get(id);
    if (item) item.count++;
    else
      items.set(id, {
        id,
        name: site ? a.site : a.type,
        category: site ? '' : a.cat,
        count: 1,
      });
  }
  // Keep selected groups visible even when another filter leaves them empty.
  if (keep.size) {
    for (const a of all) {
      const id = site ? a.siteId : typeKey(a);
      if (keep.has(id) && !items.has(id))
        items.set(id, {
          id,
          name: site ? a.site : a.type,
          category: site ? '' : a.cat,
          count: 0,
        });
    }
  }
  return Array.from(items.values()).sort(
    (a, b) =>
      a.category.localeCompare(b.category, 'es') ||
      a.name.localeCompare(b.name, 'es'),
  );
}
function change(set: Set<string>, keys: string[], add: boolean) {
  const next = new Set(set);
  keys.forEach(k => (add ? next.add(k) : next.delete(k)));
  return next;
}
export function useExportSelection(rows: Asset[] = empty) {
  const [sites, setSites] = useState(new Set<string>());
  const [types, setTypes] = useState(new Set<string>());
  const [excluded, exclude] = useState(new Set<string>());
  const [individual, select] = useState(new Set<string>());
  const [assetText, searchAsset] = useState('');
  const [siteText, searchSite] = useState('');
  const [typeText, searchType] = useState('');
  const hasScope = !!(types.size || sites.size);
  const bySite = useMemo(
    () => (sites.size ? rows.filter(a => sites.has(a.siteId)) : rows),
    [rows, sites],
  );
  const byType = useMemo(
    () => (types.size ? rows.filter(a => types.has(typeKey(a))) : rows),
    [rows, types],
  );
  const available = useMemo(
    () => (types.size ? bySite.filter(a => types.has(typeKey(a))) : bySite),
    [bySite, types],
  );
  const buildings = useMemo(
    () => groups(byType, true, sites, rows),
    [byType, sites, rows],
  );
  const categories = useMemo(
    () => groups(bySite, false, types, rows),
    [bySite, types, rows],
  );
  const chosen = useMemo(
    () =>
      available.filter(a =>
        hasScope ? !excluded.has(a.id) : individual.has(a.id),
      ),
    [hasScope, available, excluded, individual],
  );
  function chooseGroups(next: Set<string>, site: boolean) {
    (site ? setSites : setTypes)(next);
    if (!hasScope) select(new Set());
    if (!next.size && !(site ? types : sites).size) exclude(new Set());
    searchAsset('');
  }
  function chooseRows(ids: string[], add: boolean) {
    if (hasScope) exclude(prev => change(prev, ids, !add));
    else select(prev => change(prev, ids, add));
  }
  function reset() {
    select(new Set());
    exclude(new Set());
    setSites(new Set());
    setTypes(new Set());
    searchSite('');
    searchType('');
    searchAsset('');
  }
  return {
    chosen,
    available,
    assetText,
    searchAsset,
    buildings,
    categories,
    sites,
    types,
    chooseGroups,
    chooseRows,
    reset,
    siteText,
    searchSite,
    typeText,
    searchType,
    sitesCount: new Set(chosen.map(a => a.siteId)).size,
    typesCount: new Set(chosen.map(typeKey)).size,
    hasScope,
  };
}
type Selection = ReturnType<typeof useExportSelection>;
function Query({
  text,
  update,
  placeholder,
}: {
  text: string;
  update: (q: string) => void;
  placeholder: string;
}) {
  return (
    <label className={s.search}>
      <Search size={15} />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={text}
        onChange={e => update(e.target.value)}
        onPaste={e => {
          const list = e.clipboardData.getData('text');
          if (/[\r\n\t]/.test(list)) {
            e.preventDefault();
            update(list.trim().replace(/[\r\n\t]+/g, ', '));
          }
        }}
      />
      {text && (
        <button
          aria-label={'Borrar · ' + placeholder}
          onClick={() => update('')}>
          <X size={15} />
        </button>
      )}
    </label>
  );
}
function Group({
  list,
  chosen,
  toggle,
  title,
}: {
  list: Option[];
  chosen: Set<string>;
  toggle: (v: Set<string>) => void;
  title: string;
}) {
  const some = list.some(v => chosen.has(v.id));
  const all = some && list.every(v => chosen.has(v.id));
  return (
    <label className={s.category}>
      <input
        type="checkbox"
        aria-label={title}
        ref={el => {
          if (el) el.indeterminate = some && !all;
        }}
        checked={all}
        onChange={() =>
          toggle(
            change(
              chosen,
              list.map(v => v.id),
              !some,
            ),
          )
        }
      />
      {title}
      <span>
        {list.length}{' '}
        {list[0]?.category
          ? list.length === 1
            ? 'tipo'
            : 'tipos'
          : list.length === 1
            ? 'inmueble'
            : 'inmuebles'}
      </span>
    </label>
  );
}
function Facet({
  state: t,
  site = false,
}: {
  state: Selection;
  site?: boolean;
}) {
  const text = site ? t.siteText : t.typeText;
  const chosen = site ? t.sites : t.types;
  const items = site ? t.buildings : t.categories;
  const toggle = (v: Set<string>) => t.chooseGroups(v, site);
  const filtered = items.filter(v =>
    clean(v.category + ' ' + v.name).includes(clean(text)),
  );
  const blocks = new Map<string, Option[]>();
  for (const v of filtered) {
    if (!blocks.has(v.category)) blocks.set(v.category, []);
    blocks.get(v.category)!.push(v);
  }
  return (
    <section className={s.facet}>
      <div className={s.heading}>
        <b>{site ? 'Inmuebles' : 'Tipos de activo'}</b>
        {chosen.size ? (
          <button onClick={() => toggle(new Set())}>
            Quitar ({chosen.size})
          </button>
        ) : (
          <small>{site ? 'Todos los inmuebles' : 'Todos los tipos'}</small>
        )}
      </div>
      <Query
        text={text}
        update={site ? t.searchSite : t.searchType}
        placeholder={site ? 'Buscar inmueble' : 'Buscar categoría o tipo'}
      />
      <div key={text} className={s.list}>
        {filtered.length === 0 ? (
          <span>Sin coincidencias</span>
        ) : (
          <>
            {((site && filtered.length > 1) || (!!text && blocks.size > 1)) && (
              <Group
                list={filtered}
                title={text ? 'Resultados' : 'Todos los inmuebles'}
                chosen={chosen}
                toggle={toggle}
              />
            )}
            {Array.from(blocks, ([category, group]) => (
              <div key={category}>
                {category && (
                  <Group
                    title={category}
                    list={group}
                    chosen={chosen}
                    toggle={toggle}
                  />
                )}
                {group.map(item => (
                  <label
                    key={item.id}
                    data-nested={!!category}
                    data-active={chosen.has(item.id)}>
                    <input
                      aria-label={item.name}
                      type="checkbox"
                      checked={chosen.has(item.id)}
                      onChange={e =>
                        toggle(change(chosen, [item.id], e.target.checked))
                      }
                    />
                    {item.name}
                    <span>{n(item.count)}</span>
                  </label>
                ))}
              </div>
            ))}
          </>
        )}
      </div>
    </section>
  );
}
function Assets({ state: t }: { state: Selection }) {
  const [limit, show] = useState(100);
  const ids = useMemo(() => new Set(t.chosen.map(a => a.id)), [t.chosen]);
  const query = clean(t.assetText);
  const matches = useMemo(() => {
    if (!query) return t.available;
    const codes = new Set(query.split(/[,;\s]+/).filter(Boolean));
    return t.available.filter(
      a =>
        codes.has(clean(a.code)) ||
        clean([a.code, a.loc, a.site, a.type].join(' ')).includes(query),
    );
  }, [query, t.available]);
  const count = query
    ? matches.reduce((v, a) => v + Number(ids.has(a.id)), 0)
    : ids.size;
  const all = count > 0 && count === matches.length;
  const singleSite = t.sites.size === 1 || t.buildings.length === 1;
  const singleType = t.types.size === 1 || t.categories.length === 1;
  const label = query ? 'Resultados' : 'Todos los activos';
  return (
    <section className={s.facet}>
      <div className={s.heading}>
        <b>Activos</b>
        <small aria-live="polite">
          {n(ids.size)} de {n(t.available.length)}
        </small>
      </div>
      <Query
        text={t.assetText}
        update={v => {
          t.searchAsset(v);
          show(100);
        }}
        placeholder="Buscar código o ubicación"
      />
      <div
        className={s.list}
        key={JSON.stringify([query, [...t.sites], [...t.types]])}>
        {matches.length ? (
          <label className={s.category}>
            <input
              type="checkbox"
              aria-label={label}
              ref={el => {
                if (el) el.indeterminate = count > 0 && !all;
              }}
              checked={all}
              onChange={() =>
                t.chooseRows(
                  matches.map(a => a.id),
                  count === 0,
                )
              }
            />
            {label}
            <span>{n(matches.length)}</span>
          </label>
        ) : (
          <span>Sin coincidencias</span>
        )}
        {matches.slice(0, limit).map(a => (
          <label className={s.asset} key={a.id} data-active={ids.has(a.id)}>
            <input
              type="checkbox"
              aria-label={a.code}
              checked={ids.has(a.id)}
              onChange={e => t.chooseRows([a.id], e.target.checked)}
            />
            <span
              className={s.description}
              data-compact={singleSite && singleType}>
              <strong>{a.code}</strong>
              <small>
                {[!singleSite && a.site, !singleType && a.type, a.loc]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </span>
          </label>
        ))}
        {matches.length > limit && (
          <button onClick={() => show(limit + 100)}>Mostrar más</button>
        )}
      </div>
    </section>
  );
}
export function AssetSelector({ state: t }: { state: Selection }) {
  return (
    <div className={s.scope}>
      <div className={s.summary}>
        <span>
          {t.chosen.length ? (
            <>
              {n(t.sitesCount)} {t.sitesCount === 1 ? 'inmueble' : 'inmuebles'}{' '}
              · {n(t.typesCount)}{' '}
              {t.typesCount === 1 ? 'tipo de activo' : 'tipos de activo'}
            </>
          ) : t.hasScope ? (
            'Sin activos seleccionados'
          ) : (
            'Elige grupos completos o activos individuales.'
          )}
        </span>
        {(t.hasScope || t.chosen.length > 0) && (
          <button onClick={t.reset}>Quitar selección</button>
        )}
      </div>
      <div className={s.panels}>
        <Facet state={t} site />
        <Facet state={t} />
        <Assets state={t} />
      </div>
    </div>
  );
}
