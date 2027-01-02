'use client';

import { RequestStatus } from '@/components/ui/request-status';
import Link from 'next/link';
import { fold, HVAC } from './_form/inventory';
import { AssetForm, type Drafts } from './_form/asset-form';
import s from './_form/form.module.css';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Check,
  Search,
  Wind,
  ShieldCheck,
  DoorOpen,
  ArrowUpDown,
  Cpu,
  Zap,
  Droplets,
  Layers,
} from 'lucide-react';
import { useMemo, useEffect, useState, useRef } from 'react';

import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { listAdminEquipmentTypes } from '@/services/admin/equipment-types.service';
import { listAdminEquipmentProperties } from '@/services/admin/properties.service';
import type { AdminEquipmentTypeRow, AdminPropertyRow } from '@/types/admin';
import { getGemaPermissions } from '../../../../../types/gema-role';

export default function NewEquipmentPage() {
  const { user, isCheckingSession } = useAdminSession();
  const allowed =
    !!user?.is_active &&
    (user.role === 'AUDITOR' || getGemaPermissions(user.role).canManageAssets);
  if (isCheckingSession)
    return <RequestStatus className="p-6">Validando sesión…</RequestStatus>;
  if (!allowed)
    return <p className="p-6">Tu rol no permite registrar activos.</p>;
  return <NewAsset key={user?.id} />;
}
function NewAsset() {
  const [drafts, setDrafts] = useState<Drafts>({});
  const [properties, setProperties] = useState<AdminPropertyRow[]>([]);
  const [types, setTypes] = useState<AdminEquipmentTypeRow[]>([]);
  const [propertyId, setPropertyId] = useState('');
  const [category, setCategory] = useState('');
  const [initialType, setInitialType] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const client = getSupabaseClient();
    const params = new URLSearchParams(window.location.search);
    Promise.all([
      listAdminEquipmentProperties(client),
      listAdminEquipmentTypes(client),
    ])
      .then(([sites, catalog]) => {
        if (!active) return;
        const items = catalog
          .filter(t => !['SPL-EVP', 'SPL-CND'].includes(t.abreviatura ?? ''))
          .map(t =>
            ['INA', 'EXM', 'EXA'].includes(t.abreviatura ?? '') && !t.systemId
              ? { ...t, systemName: HVAC }
              : t,
          );
        const visible = sites.filter(p => p.is_active);
        const selected = items.find(
          t => t.id === params.get('type') || t.nombre === params.get('type'),
        );
        const group =
          selected?.systemName ??
          items.find(t => t.systemName === params.get('category'))?.systemName;
        setProperties(visible);
        setTypes(items);
        setPropertyId(
          visible.find(p => p.id === params.get('propertyId'))?.id ??
            (visible.length === 1 ? visible[0].id : ''),
        );
        setCategory(group ?? '');
        setInitialType(selected?.id ?? '');
        if (!visible.length || !items.length)
          setError('No hay inmuebles o tipos de activo disponibles.');
      })
      .catch(() => {
        if (active) setError('No se pudo cargar el catálogo de activos.');
      });
    return () => {
      active = false;
    };
  }, []);
  const property = properties.find(p => p.id === propertyId);
  const categories = [...new Set(types.map(t => t.systemName))].sort((a, b) =>
    a.localeCompare(b, 'es'),
  );
  const scoped = useMemo(
    () => types.filter(t => t.systemName === category),
    [category, types],
  );
  const sites = properties.map(p => ({
    id: p.id,
    name: p.name,
    description: p.address ?? p.city ?? '',
    code: p.code ?? '',
  }));
  const groups = categories.map(name => {
    const group = types.filter(t => t.systemName === name);
    return {
      id: name,
      name,
      description: group.length === 1 ? '1 tipo' : group.length + ' tipos',
      children: group.map(t => ({
        id: t.id,
        name: t.nombre,
        code: t.abreviatura ?? '',
      })),
    };
  });
  const pickCategory = (name: string, kind = '') => {
    if (name === category && !kind) return;
    setCategory(name);
    setInitialType(kind);
  };
  const ready = !!property && !!category;
  const sitePicker = (
    <Directory
      title="Inmueble"
      rows={sites}
      selected={propertyId}
      choose={setPropertyId}
      disabled={busy}
      compact={!!ready}
    />
  );
  const groupPicker = (
    <Directory
      title="Categoría"
      rows={groups}
      selected={category}
      selectedType={initialType}
      choose={pickCategory}
      disabled={busy}
      compact={!!ready}
    />
  );
  return (
    <main className={s.root}>
      <div className={s.top}>
        <div>
          <Link href="/admin/equipos" className={s.back}>
            <ArrowLeft size={15} /> Activos
          </Link>
          <h1>Nuevo activo</h1>
        </div>
      </div>
      {error ? (
        <div
          className="flex items-center gap-3 text-sm text-red-800"
          role="alert">
          {error}{' '}
          <button type="button" onClick={() => window.location.reload()}>
            Reintentar
          </button>
        </div>
      ) : !types.length ? (
        <RequestStatus>Cargando catálogo…</RequestStatus>
      ) : ready && property ? (
        <>
          <div className={s.scope}>
            {sitePicker}
            {groupPicker}
          </div>
          <AssetForm
            drafts={drafts}
            setDrafts={setDrafts}
            key={property.id + category + initialType}
            property={property}
            types={scoped}
            busy={busy}
            setBusy={setBusy}
            initialType={initialType}
          />
        </>
      ) : (
        <div className={s.directory}>
          {sitePicker}
          {groupPicker}
        </div>
      )}
    </main>
  );
}
const icons: Record<string, typeof Wind> = {
  [HVAC]: Wind,
  'Instalaciones eléctricas': Zap,
  'Instalaciones sanitarias': Droplets,
  'Instalaciones de seguridad': ShieldCheck,
  'Control de accesos': DoorOpen,
  'Equipos electrónicos': Cpu,
  'Elevación y transporte': ArrowUpDown,
};
interface Row {
  id: string;
  name: string;
  description: string;
  code?: string;
  children?: { id: string; name: string; code: string }[];
}
function Directory({
  rows,
  title,
  selected,
  choose,
  selectedType,
  disabled,
  compact,
}: {
  rows: Row[];
  title: string;
  selected: string;
  selectedType?: string;
  choose: (id: string, type?: string) => void;
  disabled: boolean;
  compact: boolean;
}) {
  const [q, query] = useState('');
  const [open, toggle] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const current = rows.find(r => r.id === selected);
  const selection = current?.children?.find(t => t.id === selectedType);
  const term = fold(q);
  const site = title === 'Inmueble';
  useEffect(() => {
    if (!open) return;
    field.current?.focus();
    function outside(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) toggle(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  const results = rows.flatMap<Row & { type?: string }>(row => {
    if (
      fold(
        [row.name, row.code, site ? row.description : ''].join(' '),
      ).includes(term)
    )
      return [row];
    return (row.children ?? [])
      .filter(t => fold(t.name + ' ' + t.code).includes(term))
      .map(t => ({
        id: row.id,
        name: t.name,
        description: row.name,
        type: t.id,
      }));
  });
  return (
    <div
      className={s.picker}
      ref={root}
      onBlur={e => {
        if (!e.currentTarget.contains(e.relatedTarget)) toggle(false);
      }}
      onKeyDown={e => {
        if (e.key === 'Escape') {
          toggle(false);
          button.current?.focus();
        }
      }}>
      {compact && (
        <>
          <span>{title}</span>
          <button
            type="button"
            ref={button}
            disabled={disabled}
            aria-expanded={open}
            aria-label={title + ' · ' + current?.name}
            onClick={() => {
              query('');
              toggle(!open);
            }}
            className={s.trigger}>
            <span>{current?.name}</span>
            <ChevronDown size={16} />
          </button>
        </>
      )}
      {(!compact || open) && (
        <section className={compact ? s.pop : s.panel}>
          <div className={s.find}>
            {!compact && (
              <h2>
                {title}
                <small>
                  {current ? (
                    <span className={s.chosen}>
                      {selection?.name ?? current.name}
                    </span>
                  ) : (
                    rows.length
                  )}
                </small>
              </h2>
            )}
            <div className={s.search}>
              <Search size={16} />
              <input
                ref={field}
                type="search"
                aria-label={site ? 'Inmueble del activo' : 'Categoría'}
                placeholder={
                  site
                    ? 'Nombre, código o dirección'
                    : 'Categoría, tipo de activo o sigla'
                }
                value={q}
                onChange={e => query(e.target.value)}
              />
            </div>
          </div>
          <div className={s.choices} key={term}>
            {!results.length && <p className={s.block}>Sin coincidencias</p>}
            {results.map(r => {
              const active =
                r.id === selected && (!r.type || r.type === selectedType);
              const Icon = compact && active ? Check : (icons[r.id] ?? Layers);
              return (
                <button
                  type="button"
                  key={r.type ?? r.id}
                  title={compact ? r.name : undefined}
                  aria-pressed={active}
                  onClick={() => {
                    choose(r.id, r.type);
                    toggle(false);
                    query('');
                  }}>
                  {!site && <Icon size={18} strokeWidth={1.7} />}
                  <span>
                    {r.name}
                    {(site || r.type) && r.description && (
                      <small>{r.description}</small>
                    )}
                  </span>
                  {!site && !r.type && <small>{r.description}</small>}
                  {active && (site || !compact) && <Check size={17} />}
                  {!active && !compact && <ChevronRight size={15} />}
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
