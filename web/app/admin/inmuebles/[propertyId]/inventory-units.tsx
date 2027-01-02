'use client';

import { RequestStatus } from '@/components/ui/request-status';
import { useSearchParams } from 'next/navigation';
import { useMemo, useState, useRef, useEffect } from 'react';
import { flushSync } from 'react-dom';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  MapPin,
  Search,
  Check,
  LayoutGrid,
  List,
} from 'lucide-react';
import { SearchInput } from '@/components/ui/search-input';
import { FilterPicker } from '@/components/admin/operation-subcategory-picker';
import { usePropertyAssets } from '@/hooks/admin/use-property-assets';
import QRCode from 'react-qr-code';
import { AdminModal } from '@/components/ui/admin-modal';
import { equipmentQr } from '@/lib/equipment-qr';
import { compareAssetLocation, locationText } from '@/lib/ubicacion';
import { inventoryTarget } from './inventory-groups';
import { mapTipoLabel } from '@/lib/equipment-labels';
import { ventilationKind } from '@/lib/ventilation';
import { getEquipmentDetailType } from '@/lib/equipment-pump-types';
import { specs } from '@/components/admin/equipment-detail/fields';
import { AssetLink } from './asset-link';
import type { AdminEquipmentTypeRow } from '@/types/admin';
import type { Group, Kind } from './inventory-groups';
import { Order, Picture } from './property-inventory';
import s from './inventory-units.module.css';

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
const compare = new Intl.Collator('es', { numeric: true }).compare;
const viewKey = 'gema.propertyAssets.view';
type View = 'cards' | 'list';
function savedView(): View {
  try {
    return typeof window !== 'undefined' &&
      window.localStorage.getItem(viewKey) === 'list'
      ? 'list'
      : 'cards';
  } catch {
    return 'cards';
  }
}

export default function InventoryUnits({
  groups,
  id,
  typeId,
  catalog,
}: {
  groups: Group[];
  id: string;
  typeId: string;
  catalog: AdminEquipmentTypeRow[];
}) {
  const target = useMemo(
    () => inventoryTarget(groups, catalog, typeId),
    [groups, catalog, typeId],
  );
  const ids = target?.ids;
  const { equipos, loadingAssets, assetError } = usePropertyAssets(
    target ? id : '',
    ids,
  );
  const family = !!target?.tile.members || !!target?.ventilation;
  const title = target?.tile.nombre ?? 'Activos';
  const [view, setView] = useState<View>(savedView);
  function switchView(next: View) {
    setView(next);
    try {
      window.localStorage.setItem(viewKey, next);
    } catch {
      /* Se conserva en esta pantalla si el navegador bloquea el almacenamiento. */
    }
  }
  const params = useSearchParams();
  const [zoom, setZoom] = useState(false);
  const [query, setQuery] = useState(params.get('buscar') || '');
  const [filter, setFilter] = useState(params.get('subrubro') || '');
  const [brandFilter, setBrandFilter] = useState(params.get('marca') || '');
  const [order, setOrder] = useState(params.get('orden') || 'az');
  const [selected, setSelected] = useState(params.get('activo') || '');
  const [page, setPage] = useState(() =>
    Math.max(0, parseInt(params.get('pagina') || '1', 10) - 1 || 0),
  );
  const [expanded, setExpanded] = useState<string | null>(
    params.get('abierto'),
  );
  const base = '/admin/inmuebles/' + id;
  const items = useMemo(() => {
    if (!target) return [];
    const lookup = new Map(target.members.map(t => [t.id, t]));
    return equipos.flatMap(r => {
      const t = lookup.get(r.id_equipamento ?? '');
      if (!t) return [];
      const d = r.equipment_detail;
      const field = (k: string) =>
        typeof d?.[k] === 'string' || typeof d?.[k] === 'number'
          ? String(d[k]).trim()
          : '';
      const level = locationText(r.ubicacion, null) || 'Sin nivel';
      const place = locationText(r.ubicacion, r.detalle_ubicacion) || level;
      const code = r.codigo || 'Sin código';
      const brand = field('marca') || field('marca_motor');
      const model = field('modelo') || field('modelo_motor');
      const ventType =
        target.vent.byId.get(t.id) || ventilationKind(field('tipo'));
      const subtype = field('subtipo') || field('sub_tipo');
      const kind = getEquipmentDetailType(d, t.abreviatura);
      const group = target.ventilation
        ? mapTipoLabel(ventType || 'Sin clasificar')
        : target.tile.members
          ? t.nombre
              .replace(/^Bombas (de )?/, '')
              .replace(/^./, c => c.toUpperCase())
          : kind;
      const key = target.tile.members ? t.id : normalize(group);
      return [
        {
          id: r.id,
          raw: r,
          t,
          code,
          brand,
          model,
          group,
          key,
          level,
          place,
          subtype,
          area: place === level ? '' : r.detalle_ubicacion?.trim() || '',
          text: normalize(
            [
              code,
              place,
              brand,
              model,
              t.nombre,
              kind,
              subtype,
              group,
              field('serie'),
              field('numero_unidad'),
            ].join(' '),
          ),
        },
      ];
    });
  }, [equipos, target]);
  type Unit = (typeof items)[number];
  const options = Array.from(
    new Map(items.filter(x => x.key).map(x => [x.key, x.group])),
    ([key, name]) => ({ key, name }),
  ).sort((a, b) => compare(a.name, b.name));
  const showTypes = family || options.length > 1 || !!filter;
  const brands = Array.from(
    new Map(
      items.map(x => [
        normalize(x.brand) || '__unknown',
        x.brand || 'Sin marca registrada',
      ]),
    ),
    ([key, name]) => ({ key, name }),
  ).sort((a, b) => compare(a.name, b.name));
  const list = useMemo(
    () =>
      items
        .filter(
          x =>
            (!filter || x.key === filter) &&
            (!brandFilter ||
              (normalize(x.brand) || '__unknown') === brandFilter) &&
            x.text.includes(normalize(query)),
        )
        .sort((a, b) =>
          order === 'place' || order === 'placeDesc'
            ? compareAssetLocation(a.raw, b.raw, order === 'placeDesc')
            : compare(a.code, b.code) * (order === 'za' ? -1 : 1),
        ),
    [items, order, filter, brandFilter, query],
  );
  const sections = useMemo(() => {
    if (!family) return [];
    const groups = new Map<string, Unit[]>();
    for (const unit of list) {
      const rows = groups.get(unit.key);
      if (rows) rows.push(unit);
      else groups.set(unit.key, [unit]);
    }
    return Array.from(groups.values()).sort((a, b) =>
      target?.ventilation
        ? compare(a[0].group, b[0].group)
        : (ids?.indexOf(a[0].t.id) ?? 0) - (ids?.indexOf(b[0].t.id) ?? 0),
    );
  }, [family, list, target, ids]);
  const current =
    expanded === ''
      ? undefined
      : (sections.find(rows => rows[0].key === expanded) ?? sections[0]);
  const collection = family ? (current ?? []) : list;
  const size = 12;
  const last = Math.max(0, Math.ceil(collection.length / size) - 1);
  const pos = Math.min(page, last);
  const startPage = Math.max(0, Math.min(pos - 2, last - 4));
  const pages = Array.from(
    { length: Math.min(last + 1, 5) },
    (_, i) => startPage + i,
  );
  const visible = collection.slice(pos * size, (pos + 1) * size);
  const chosen = visible.find(x => x.id === selected) ?? visible[0];
  const restored = useRef(false);
  const detailOpen = params.has('ficha');
  useEffect(() => {
    if (detailOpen) {
      restored.current = false;
      return;
    }
    if (!chosen || restored.current || !params.has('activo')) return;
    restored.current = true;
    const frame = requestAnimationFrame(() =>
      document
        .getElementById('unit-' + chosen.id)
        ?.scrollIntoView({ block: 'nearest', behavior: 'instant' }),
    );
    return () => cancelAnimationFrame(frame);
  }, [chosen, detailOpen, params]);
  const pager = last > 0 && (
    <footer aria-label="Paginación">
      <span className={s.range} aria-live="polite">
        <strong>
          {pos * size + 1}–{pos * size + visible.length}
        </strong>{' '}
        de {collection.length} activos
      </span>
      <button
        aria-label="Anterior"
        disabled={!pos}
        onClick={() => setPage(pos - 1)}>
        <ChevronLeft size={16} />
      </button>
      {pages.map(i => (
        <button
          key={i}
          aria-label={'Página ' + (i + 1)}
          aria-current={i === pos ? 'page' : undefined}
          onClick={() => setPage(i)}>
          {i + 1}
        </button>
      ))}
      <button
        aria-label="Siguiente"
        disabled={pos === last}
        onClick={() => setPage(pos + 1)}>
        <ChevronRight size={16} />
      </button>
    </footer>
  );
  function toggleGroup(key: string, container: HTMLElement) {
    const boxes = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? []
      : Array.from(container.querySelectorAll<HTMLElement>('[data-subgroup]'));
    const heights = boxes.map(box => box.getBoundingClientRect().height);
    flushSync(() => {
      setExpanded(key);
      setPage(0);
      setSelected('');
    });
    boxes.forEach(box =>
      box.getAnimations().forEach(animation => animation.cancel()),
    );
    const targets = boxes.map(box => box.offsetHeight);
    boxes.forEach((box, i) => {
      if (Math.abs(heights[i] - targets[i]) < 1) return;
      box.animate(
        [{ height: heights[i] + 'px' }, { height: targets[i] + 'px' }],
        { duration: 210, easing: 'cubic-bezier(.22,.7,.25,1)' },
      );
    });
  }
  function reset() {
    setPage(0);
    setSelected('');
    setExpanded(null);
  }
  const photo = (t: Kind) => (
    <span className={s.photo}>
      <Picture kind={t} eager />
    </span>
  );
  function action(x: Unit) {
    return (
      <AssetLink
        className={s.link}
        id={x.id}
        context={{
          buscar: query,
          subrubro: filter,
          marca: brandFilter,
          orden: order === 'az' ? '' : order,
          activo: x.id,
          pagina: pos ? String(pos + 1) : '',
          abierto: expanded ?? '',
        }}>
        Ver ficha <ArrowRight size={15} />
      </AssetLink>
    );
  }
  function preview(x: Unit, side = false) {
    const values = specs({
      equipment_detail: x.raw.equipment_detail,
      equipmentAbbreviation: x.t.abreviatura ?? null,
    });
    if (x.brand && !values['Marca'] && !values['Marca del motor'])
      values['Marca'] = x.brand;
    if (x.model && !values['Modelo'] && !values['Modelo del motor'])
      values['Modelo'] = x.model;
    if (x.subtype && !values['Subtipo']) values['Subtipo'] = x.subtype;
    const facts = Object.entries(values)
      .filter(([, v]) => v)
      .slice(0, 6);
    return (
      <div key={x.id} className={side ? s.side : s.preview}>
        <div className={s.media}>
          {photo(x.t)}
          {x.raw.codigo && (
            <button
              type="button"
              className={s.qr}
              aria-label={'Ampliar QR de ' + x.code}
              title="Ampliar QR"
              onClick={() => setZoom(true)}>
              <QRCode
                size={76}
                level="M"
                value={equipmentQr(x.id, x.raw.codigo)}
              />
            </button>
          )}
        </div>
        {side && (
          <>
            <div>
              <small>{x.t.nombre}</small>
              <h3>{x.code}</h3>
              <p>
                <MapPin size={14} />
                {x.place}
              </p>
            </div>
          </>
        )}
        {facts.length > 0 && (
          <dl>
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {action(x)}
      </div>
    );
  }
  function units(rows: Unit[]) {
    const table = view === 'list';
    return (
      <div key={view + pos} className={table ? s.list : s.cards}>
        {table && (
          <div className={s.columns}>
            <span>Activo</span>
            <span>Ubicación</span>
          </div>
        )}
        {rows.map(x => {
          const open = chosen?.id === x.id;
          return (
            <div key={x.id} className={s.unit}>
              <button
                id={'unit-' + x.id}
                className={table ? s.row : s.card}
                aria-pressed={open}
                onClick={() => setSelected(x.id)}>
                {table ? (
                  <>
                    <span>
                      <b>{x.code}</b>
                      <small>
                        {[x.brand, x.model].filter(Boolean).join(' · ')}
                      </small>
                    </span>
                    <span>
                      {x.level}
                      <small>{x.area}</small>
                    </span>
                    {open ? <Check size={16} /> : <ChevronRight size={15} />}
                  </>
                ) : (
                  <>
                    <b>
                      {x.code}
                      {open && <Check size={15} strokeWidth={2.5} />}
                    </b>
                    <span>{x.place}</span>
                  </>
                )}
              </button>
              {open && <div className={s.mobile}>{preview(x)}</div>}
            </div>
          );
        })}
      </div>
    );
  }
  return (
    <section className={s.shell} aria-label="Activos del inmueble">
      <div className={s.head}>
        <Link
          href={
            target
              ? base + '?especialidad=' + encodeURIComponent(target.group.id)
              : base
          }
          className={s.back}
          aria-label="Volver a Activos"
          title="Volver a Activos"
          scroll={false}>
          <ArrowLeft size={18} />
        </Link>
        <div>
          <h2>{title}</h2>
          {!loadingAssets && !assetError && (
            <div className={s.totals} aria-live="polite">
              <span>
                {list.length}
                {list.length !== items.length && ' de ' + items.length}{' '}
                {items.length === 1 ? 'activo' : 'activos'}
              </span>
              {family && (
                <span>
                  {sections.length} {sections.length === 1 ? 'tipo' : 'tipos'}
                </span>
              )}
            </div>
          )}
        </div>
        {target?.tile.abreviatura === 'VRF' && (
          <Link
            className={s.systems}
            href={
              '/admin/equipos/sistemas?propertyId=' + id + '&origen=inmueble'
            }>
            Ver sistemas <ArrowRight size={15} />
          </Link>
        )}
        <div role="group" aria-label="Vista de activos" className={s.switcher}>
          <button
            type="button"
            aria-pressed={view === 'cards'}
            onClick={() => switchView('cards')}
            aria-label="Tarjetas"
            title="Tarjetas">
            <LayoutGrid size={16} />
            <span>Tarjetas</span>
          </button>
          <button
            type="button"
            aria-pressed={view === 'list'}
            onClick={() => switchView('list')}
            aria-label="Lista"
            title="Lista">
            <List size={17} />
            <span>Lista</span>
          </button>
        </div>
      </div>
      <div className={s.tools} data-subgroups={showTypes}>
        <label>
          <Search size={16} />
          <SearchInput
            compact
            value={query}
            onChange={v => {
              reset();
              setQuery(v);
            }}
            placeholder="Buscar código, ubicación o modelo"
          />
        </label>
        {showTypes && (
          <FilterPicker
            options={options}
            label="Tipo de activo"
            noun="tipo"
            allLabel="Todos los tipos"
            value={filter}
            searchable={false}
            onChange={v => {
              reset();
              setFilter(v);
            }}
          />
        )}
        <FilterPicker
          options={brands}
          label="Marca"
          noun="marca"
          allLabel="Todas las marcas"
          value={brandFilter}
          searchable={brands.length > 6}
          onChange={v => {
            setPage(0);
            setSelected('');
            if (expanded === '') setExpanded(null);
            setBrandFilter(v);
          }}
        />
        <Order
          units
          value={order}
          change={v => {
            setSelected('');
            setPage(0);
            setOrder(v);
          }}
        />
      </div>
      {!ids?.length || assetError || loadingAssets || !list.length ? (
        <p role="status" className={s.empty}>
          {!ids?.length
            ? 'Sin equipos registrados'
            : assetError ||
              (loadingAssets ? (
                <RequestStatus>Cargando activos…</RequestStatus>
              ) : (
                'Sin coincidencias'
              ))}
        </p>
      ) : (
        <div className={chosen ? s.split : s.closed}>
          {family ? (
            <div className={s.groups}>
              {sections.map(rows => {
                const first = rows[0],
                  open = rows === current;
                return (
                  <div className={s.box} data-subgroup key={first.key}>
                    <button
                      className={s.group}
                      aria-expanded={open}
                      onClick={event =>
                        toggleGroup(
                          open ? '' : first.key,
                          event.currentTarget.closest('section')!,
                        )
                      }>
                      {photo(first.t)}
                      <b>{first.group}</b>
                      <span className={s.count}>
                        {rows.length}
                        <span className="sr-only">
                          {' '}
                          {rows.length === 1 ? 'activo' : 'activos'}
                        </span>
                      </span>
                      <ChevronDown size={16} />
                    </button>
                    {open && (
                      <>
                        {units(visible)}
                        {pager}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className={s.box}>
              {units(visible)}
              {pager}
            </div>
          )}
          {chosen && preview(chosen, true)}
        </div>
      )}
      {chosen?.raw.codigo && zoom && (
        <AdminModal
          open
          title={chosen.code}
          maxWidthClassName="max-w-[340px]"
          onClose={() => setZoom(false)}>
          <div className={s.zoom}>
            <QRCode
              size={232}
              level="M"
              value={equipmentQr(chosen.id, chosen.raw.codigo)}
            />
          </div>
        </AdminModal>
      )}
    </section>
  );
}
