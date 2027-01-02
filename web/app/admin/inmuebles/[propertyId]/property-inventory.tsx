'use client';

import { LoadingSpinner } from '@/components/ui/request-status';
import { useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AssetLink } from './asset-link';

import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Camera,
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
} from 'lucide-react';
import type { AdminEquipmentTypeRow } from '@/types/admin';
import type { DBEquipo } from '@/services/admin/property-assets';
import { compareAssetLocation, locationText } from '@/lib/ubicacion';
import { ventilationCatalog, ventilationKind } from '@/lib/ventilation';
import { SearchInput } from '@/components/ui/search-input';
import { FilterPicker } from '@/components/admin/operation-subcategory-picker';
import { familyTiles, type Group, type Kind } from './inventory-groups';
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
export function Picture({ kind, eager }: { kind: Kind; eager: boolean }) {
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
  { key: 'place', name: 'Ubicación ascendente' },
  { key: 'placeDesc', name: 'Ubicación descendente' },
];
export function Order({
  units,
  value,
  change,
}: {
  units: boolean;
  value: string;
  change: (s: string) => void;
}) {
  const Icon =
    value === 'az' || value === 'least' || value === 'place'
      ? ArrowUpNarrowWide
      : ArrowDownWideNarrow;
  return (
    <div className={s.order} data-units={units || undefined}>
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
  initialSpecialty,
  rows,
  types,
  property,
  canManage,
}: {
  changeImage: (type: AdminEquipmentTypeRow) => void;
  uploading: string | null;
  groups: Group[];
  initialSpecialty?: string;
  rows: DBEquipo[];
  types: AdminEquipmentTypeRow[];
  property: { id: string; name: string };
  canManage: boolean;
}) {
  const base = '/admin/inmuebles/' + property.id;
  const params = useSearchParams();
  const [query, setQuery] = useState(params.get('buscar') ?? '');
  const [selected, setSelected] = useState(initialSpecialty || groups[0]?.id);

  const [limit, setLimit] = useState(() =>
    Math.max(12, Math.min(rows.length, Number(params.get('limite')) || 12)),
  );
  const [sorting, sort] = useState('most');
  const [unitSorting, sortUnits] = useState(params.get('orden') || 'az');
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
        ? (ventCodes.get(clean(ventilationKind(row.inventory_kind ?? ''))) ??
            original)
        : original;
    });
  }, [types, rows, ventilation]);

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
              displayCodes[i] === 'PRE' ? 'presurizador de escaleras' : '',
              catalog.byId.has(id) ? 'ventilacion mecanica' : '',
            ].join(' '),
          ),
        };
      })
      .sort((a, b) => collator.compare(a.r.codigo ?? '', b.r.codigo ?? ''));
  }, [rows, types, displayCodes, ventilation]);
  const active = groups.find(g => g.id === selected) ?? groups[0];
  const tiles = useMemo(() => (active ? familyTiles(active) : []), [active]);
  const results = useMemo(() => {
    if (!needle) return [];
    const matches = index.filter(x => x.text.includes(needle));
    if (unitSorting === 'za') matches.reverse();
    if (unitSorting === 'place' || unitSorting === 'placeDesc')
      matches.sort((a, b) =>
        compareAssetLocation(a.r, b.r, unitSorting === 'placeDesc'),
      );
    return matches;
  }, [index, needle, unitSorting]);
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

    setLimit(12);
  }
  const units = (
    <div className={s.units}>
      {results.slice(0, limit).map(({ r, place, type, level, area }) => (
        <AssetLink
          key={r.id}
          id={r.id}
          context={{
            buscar: query,
            especialidad: selected ?? '',
            orden: unitSorting,
            limite: String(limit),
          }}>
          <b>{r.codigo}</b>
          <span>{needle ? type : level}</span>
          <span>{(needle ? place : area) || '—'}</span>
          <ArrowUpRight size={15} />
        </AssetLink>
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
  const cards = !needle && active && (
    <div className={s.kinds}>
      {[...tiles]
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
              <Link
                className={s.open}
                data-kind={key}
                href={base + '?tipo=' + encodeURIComponent(key)}
                scroll={false}>
                {content}
              </Link>
              {canManage && !t.members && source && (
                <button
                  className={s.photo}
                  aria-label={'Cambiar imagen de ' + t.nombre}
                  title="Cambiar imagen del tipo de activo"
                  disabled={!!uploading}
                  onClick={() => changeImage(source)}>
                  {uploading === source.id ? (
                    <LoadingSpinner />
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
        <div className={s.explorer}>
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
            <div className={s.catalog} key={active.id}>
              <div className={s.title}>
                <h2>{active.nombre}</h2>
                <Order units={false} value={sorting} change={sort} />
              </div>
              {cards}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
