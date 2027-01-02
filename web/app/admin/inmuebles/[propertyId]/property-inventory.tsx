'use client';

import { useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';

import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Camera,
  Loader2,
  ChevronRight,
  ChevronDown,
  ArrowUpRight,
  Plus,
  Search,
  Fan,
  DoorOpen,
  ArrowUpDown,
  Cpu,
  ShieldCheck,
  Zap,
  Droplets,
  Boxes,
  Layers,
  ArrowLeft,
} from 'lucide-react';
import type { AdminEquipmentTypeRow } from '@/types/admin';
import type { DBEquipo } from '@/services/admin/property-assets';
import { locationText } from '@/lib/ubicacion';
import { ventilationCatalog, ventilationKind } from '@/lib/ventilation';
import { SearchInput } from '@/components/ui/search-input';
import { FilterPicker } from '@/components/admin/operation-subcategory-picker';
import {
  familyTiles,
  type Group,
  type Kind,
  type Tile,
} from './inventory-groups';
import { names, hvacFamilies } from './inventory-labels';
import { cover, catalogPhoto } from './equipment-cover';
import s from './property-inventory.module.css';

const clean = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const fmt = (n: number) => n.toLocaleString('en-US');
const collator = new Intl.Collator('es', { numeric: true });
function SpecialtyIcon({ group }: { group: Group }) {
  const name = clean(group.nombre);
  const Icon =
    (
      [
        ['climat', Fan],
        ['acceso', DoorOpen],
        ['elevacion', ArrowUpDown],
        ['electron', Cpu],
        ['seguridad', ShieldCheck],
        ['electric', Zap],
        ['sanitar', Droplets],
      ] as const
    ).find(([term]) => name.includes(term))?.[1] ?? Boxes;
  return <Icon size={19} strokeWidth={1.7} />;
}
const ventilationNames: Record<string, string> = {
  JF: 'Jet Fan',
  PRE: 'Presurizadores',
  EXM: 'Extracción de monóxido',
  EXA: 'Extracción de aire',
  INA: 'Inyección de aire',
  VENT: 'Ventilación sin clasificar',
};
const scenes = new Set([
  'MAMP',
  'CISAP',
  'CISBCI',
  'BDESG',
  'GELEC',
  'RHUM',
  'SEGPEAT',
  'SEGVEH',
  'SUBEST',
  'TRAIS',
  'TTA',
]);
function Picture({ kind, eager }: { kind: Kind; eager: boolean }) {
  const code = kind.abreviatura ?? '';
  const [broken, setBroken] = useState<string[]>([]);
  const src = [cover(kind), catalogPhoto(code)].find(
    url => url && !broken.includes(url),
  );
  if (!src) return <span className={s.noPhoto}>Sin foto</span>;
  return (
    <Image
      unoptimized
      width={240}
      height={140}
      alt=""
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      data-scene={scenes.has(code) || undefined}
      data-model={code}
      src={src}
      onError={() => setBroken(prev => [...prev, src])}
    />
  );
}
const typeOrder = [
  { key: 'most', name: 'Más activos' },
  { key: 'least', name: 'Menos activos' },
  { key: 'az', name: 'Nombre de A a Z' },
  { key: 'za', name: 'Nombre de Z a A' },
];
const assetOrder = [
  { key: 'az', name: 'Código de A a Z' },
  { key: 'za', name: 'Código de Z a A' },
  { key: 'place', name: 'Por ubicación' },
];
function Order({
  units,
  value,
  change,
}: {
  units: boolean;
  value: string;
  change: (s: string) => void;
}) {
  const Icon =
    value === 'az' || value === 'least'
      ? ArrowUpNarrowWide
      : ArrowDownWideNarrow;
  return (
    <div className={s.order}>
      <Icon size={16} aria-hidden />
      <FilterPicker
        required
        searchable={false}
        options={units ? assetOrder : typeOrder}
        value={value}
        label={units ? 'Ordenar activos' : 'Ordenar tipos'}
        noun="orden"
        allLabel="Ordenar"
        onChange={change}
      />
    </div>
  );
}
export default function PropertyInventory({
  changeImage,
  uploading,
  groups,
  rows,
  types,
  property,
  canManage,
}: {
  changeImage: (type: AdminEquipmentTypeRow) => void;
  uploading: string | null;
  groups: Group[];
  rows: DBEquipo[];
  types: AdminEquipmentTypeRow[];
  property: { id: string; name: string };
  canManage: boolean;
}) {
  const base = '/admin/inmuebles/' + property.id;
  const browser = useRef<HTMLDivElement>(null);
  function openKind(id: string, familyId = family, restore = '') {
    setFamily(familyId);
    setKind(id);
    setLimit(12);
    requestAnimationFrame(() => {
      const box = browser.current;
      if (restore && box) {
        const button = box.querySelector<HTMLButtonElement>(
          '[data-kind="' + restore + '"]',
        );
        button?.focus({ preventScroll: true });
        button?.scrollIntoView({ block: 'nearest' });
        return;
      }
      if (box && box.getBoundingClientRect().top < 0)
        box.scrollIntoView({
          behavior: matchMedia('(prefers-reduced-motion: reduce)').matches
            ? 'instant'
            : 'smooth',
          block: 'start',
        });
    });
  }
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(groups[0]?.id);
  const [kind, setKind] = useState('');
  const [limit, setLimit] = useState(12);
  const [sorting, sort] = useState('most');
  const [unitSorting, sortUnits] = useState('az');
  const ventilation = useMemo(() => ventilationCatalog(types), [types]);
  const displayCodes = useMemo(() => {
    const catalog = ventilation;
    const codes = new Map(types.map(t => [t.id, t.abreviatura ?? '']));
    const ventCodes = new Map(
      [...catalog.byId]
        .filter(([, value]) => value)
        .map(([id, value]) => [clean(value), codes.get(id)!]),
    );
    return rows.map(row => {
      const id = row.id_equipamento ?? '';
      const original = codes.get(id) ?? '';
      return original === 'VENT'
        ? (ventCodes.get(clean(ventilationKind(row.inventory_kind ?? ''))) ?? original)
        : original;
    });
  }, [types, rows, ventilation]);
  const [family, setFamily] = useState('');
  const needle = clean(query.trim());
  const index = useMemo(() => {
    const catalog = ventilation;
    const byId = new Map(types.map(t => [t.id, t]));
    return rows
      .map((r, i) => {
        const id = r.id_equipamento ?? '';
        const t = byId.get(id);
        const place = locationText(r.ubicacion, r.detalle_ubicacion);
        const level = locationText(r.ubicacion, null) || 'Sin nivel';
        const area = place === level ? '' : r.detalle_ubicacion?.trim() || '';
        return {
          r,
          place,
          level,
          area,
          type: ventilationNames[displayCodes[i]] ?? t?.nombre,
          groupId: id,
          text: clean(
            [
              r.codigo,
              place,
              t?.nombre,
              t?.abreviatura,
              t?.systemName,
              displayCodes[i],
              names[t?.abreviatura ?? ''],
              hvacFamilies.find(f => f.codes.includes(t?.abreviatura ?? ''))
                ?.name,
              ventilationNames[displayCodes[i]],
              displayCodes[i] === 'PRE' ? 'presurizador de escaleras presurizacion' : '',
              displayCodes[i] === 'JF' ? 'jet fans jetfans' : '',
              displayCodes[i] === 'INA' ? 'inyectores' : '',
              ['EXA', 'EXM'].includes(displayCodes[i]) ? 'extractores' : '',
              catalog.byId.has(id) ? 'ventilacion mecanica' : '',
            ].join(' '),
          ),
        };
      })
      .sort((a, b) => collator.compare(a.r.codigo ?? '', b.r.codigo ?? ''));
  }, [rows, types, displayCodes, ventilation]);
  const active = groups.find(g => g.id === selected) ?? groups[0];
  const tiles = useMemo(() => (active ? familyTiles(active) : []), [active]);
  const parent = tiles.find(t => t.id === family && t.members);
  const current = active?.types.find(t => t.id === kind);
  const results = useMemo(() => {
    if (!needle && !kind) return [];
    const matches = index.filter(x =>
      needle ? x.text.includes(needle) : x.groupId === kind,
    );
    if (unitSorting === 'za') matches.reverse();
    if (unitSorting === 'place')
      matches.sort((a, b) => collator.compare(a.place, b.place));
    return matches;
  }, [index, needle, kind, unitSorting]);
  const orderUnits = (
    <Order
      units
      value={unitSorting}
      change={v => {
        sortUnits(v);
        setLimit(12);
      }}
    />
  );
  function choose(id: string) {
    setSelected(id);
    setFamily('');
    setKind('');
    setLimit(12);
  }
  const detail = (t: Kind) =>
    t.abreviatura === 'VRF'
      ? '/admin/equipos/sistemas?propertyId=' + property.id + '&origen=inmueble'
      : base + '/especialidad/' + t.id;
  const units = (
    <div className={s.units}>
      {results.slice(0, limit).map(({ r, place, type, level, area }) => (
        <a
          key={r.id}
          href={
            base + '/especialidad/' + r.id_equipamento + '?equipmentId=' + r.id
          }
          target="_blank"
          rel="noopener">
          <b>{r.codigo}</b>
          <span>{needle ? type : level}</span>
          <span>{(needle ? place : area) || '—'}</span>
          <ArrowUpRight size={15} />
        </a>
      ))}
      {!results.length && <p>Sin coincidencias</p>}
      {limit < results.length && (
        <button onClick={() => setLimit(limit + 24)}>
          Mostrar más ({fmt(limit)} de {fmt(results.length)})
          <ChevronDown size={15} />
        </button>
      )}
    </div>
  );
  const items: Tile[] = parent?.members ?? tiles;
  const cards = !needle && active && !current && (
    <div className={s.kinds}>
      {[...items]
        .sort((a, b) => {
          const delta =
            sorting === 'most'
              ? b.count - a.count
              : sorting === 'least'
                ? a.count - b.count
                : 0;
          return (
            delta ||
            collator.compare(a.nombre, b.nombre) * (sorting === 'za' ? -1 : 1)
          );
        })
        .map((t, index) => {
          const key = t.id;
          const source = t;
          const breakdown = t.members
            ? t.members.length + ' tipos'
            : ventilation.byId.has(key)
              ? 'Subrubros'
              : null;
          const content = (
            <>
              <span className={s.thumb}>
                <Picture kind={t} eager={index < 3} />
              </span>
              <span>{t.nombre}</span>
              <span className={s.meta}>
                <strong>
                  {fmt(t.count)} {t.count === 1 ? 'activo' : 'activos'}
                </strong>
                {breakdown && (
                  <span className={s.breakdown}>
                    <Layers size={14} aria-hidden />
                    {breakdown}
                  </span>
                )}
              </span>
              <ChevronRight size={15} />
            </>
          );
          return (
            <div key={key} className={s.tile}>
              {ventilation.byId.has(t.id) ? (
                <Link className={s.open} data-kind={key} href={detail(t)}>
                  {content}
                </Link>
              ) : (
                <button
                  className={s.open}
                  data-kind={key}
                  onClick={() =>
                    t.members ? openKind('', key) : openKind(key)
                  }>
                  {content}
                </button>
              )}
              {canManage && !t.members && source && (
                <button
                  className={s.photo}
                  aria-label={'Cambiar imagen de ' + t.nombre}
                  title="Cambiar imagen del tipo de activo"
                  disabled={!!uploading}
                  onClick={() => changeImage(source)}>
                  {uploading === source.id ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <Camera size={15} />
                  )}
                </button>
              )}
            </div>
          );
        })}
    </div>
  );
  return (
    <section className={s.root} aria-label="Inventario por especialidad">
      <div className={s.tools}>
        <div className={s.search}>
          <Search size={16} />
          <SearchInput
            value={query}
            onChange={v => {
              setQuery(v);
              setLimit(12);
            }}
            placeholder="Buscar por código, tipo o ubicación"
            ariaLabel="Buscar activos"
            className={s.input}
          />
        </div>
        {canManage && (
          <>
            <Link
              className={s.action}
              href={
                '/admin/equipos?tab=bajas&inmueble=' +
                encodeURIComponent(property.name)
              }>
              Gestionar bajas
            </Link>
            <Link
              className={s.create}
              href={'/admin/equipos/nuevo?propertyId=' + property.id}>
              <Plus size={16} />
              Nuevo activo
            </Link>
          </>
        )}
      </div>
      {needle ? (
        <div className={s.panel}>
          <div className={s.head}>
            <strong>
              {fmt(results.length)}{' '}
              {results.length === 1 ? 'activo' : 'activos'}
            </strong>
            {orderUnits}
          </div>
          {units}
        </div>
      ) : !groups.length ? (
        <p>Sin activos vigentes</p>
      ) : (
        <div className={s.explorer} ref={browser}>
          <aside className={s.index}>
            <h2>Especialidades</h2>
            <div className={s.directory}>
              {groups.map(g => (
                <button
                  key={g.id}
                  disabled={!g.totalEquipos}
                  aria-pressed={g === active}
                  onClick={() => choose(g.id)}>
                  <SpecialtyIcon group={g} />
                  <span>{g.nombre}</span>
                  <b>{fmt(g.totalEquipos)}</b>
                </button>
              ))}
            </div>
          </aside>
          {active && (
            <div className={s.catalog} key={active.id + family + kind}>
              <div className={s.title}>
                {current ? (
                  <>
                    <button
                      className={s.back}
                      aria-label={
                        'Volver a ' + (parent?.nombre ?? active.nombre)
                      }
                      title={'Volver a ' + (parent?.nombre ?? active.nombre)}
                      onClick={() => openKind('', family, kind)}>
                      <ArrowLeft size={17} />
                    </button>
                    <h2>{current.nombre}</h2>
                    <a href={detail(current)} target="_blank" rel="noopener">
                      {current.abreviatura === 'VRF'
                        ? 'Ver sistemas'
                        : 'Ver detalle'}
                      <ArrowUpRight size={15} />
                    </a>
                  </>
                ) : (
                  <>
                    {parent && (
                      <button
                        className={s.back}
                        aria-label={'Volver a ' + active.nombre}
                        title={'Volver a ' + active.nombre}
                        onClick={() => openKind('', '', family)}>
                        <ArrowLeft size={17} />
                      </button>
                    )}
                    <h2>{parent?.nombre ?? active.nombre}</h2>
                    <Order units={false} value={sorting} change={sort} />
                  </>
                )}
              </div>
              {current ? (
                <div className={s.panel}>
                  <div className={s.head}>
                    <strong>
                      {fmt(current.count)}{' '}
                      {current.count === 1 ? 'activo' : 'activos'}
                    </strong>
                    {orderUnits}
                  </div>
                  {units}
                </div>
              ) : (
                cards
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
