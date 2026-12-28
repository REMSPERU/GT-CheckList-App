'use client';

import { Suspense, useState } from 'react';

import { PropertiesGrid } from '@/components/admin/properties-grid';
import { PropertyDrawer } from '@/components/admin/property-drawer';
import { Alert } from '@/components/ui/alert';
import { SearchInput } from '@/components/ui/search-input';
import { SelectField } from '@/components/ui/select-field';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { useAdminProperties } from '@/hooks/admin/use-admin-properties';

import { ChevronDown, Plus, Search, LayoutGrid, List } from 'lucide-react';

const filterLabelClass =
  'grid min-w-0 gap-1.5 text-sm font-semibold text-slate-700';
const selectClass =
  'h-11 w-full min-w-0 appearance-none rounded-lg border border-slate-300 bg-white pl-3 pr-10 text-base font-normal text-slate-900 focus:border-emerald-700 focus:outline-2 focus:outline-emerald-700';
const chevronClass =
  'pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-500';

function AdminPropertiesContent() {
  const properties = useAdminProperties();
  const { user } = useAdminSession();
  const canCreate = !!user?.is_active && user.role !== 'AUDITOR';
  const [list, setList] = useState(false);
  const [resultFilter, setResultFilter] = useState('any');
  const hasIndicators =
    properties.status !== 'inactive' &&
    !properties.operabilityUnavailable &&
    properties.indicatorsLoaded;
  const canFilterDown = Object.values(properties.operability).some(
    row => row.snapshot?.down_assets != null,
  );
  const filter =
    hasIndicators && (resultFilter !== 'down' || canFilterDown)
      ? resultFilter
      : 'any';
  const items = properties.filteredItems.filter(item => {
    if (filter === 'any') return true;
    if (item.is_active === false) return false;
    const metrics = properties.operability[item.id];
    if (filter === 'down') return (metrics?.snapshot?.down_assets ?? 0) > 0;
    return filter === 'rated'
      ? metrics?.percent != null
      : metrics?.percent == null;
  });
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  return (
    <div className="@container grid min-w-0 gap-5 px-4 py-5 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-2xl font-semibold tracking-tight text-[#0b2d25]">
          Inmuebles
        </h1>
        {canCreate && (
          <button
            type="button"
            onClick={() => setIsDrawerOpen(true)}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#072e27] px-4 text-sm font-semibold text-white transition hover:bg-[#104638] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700">
            <Plus size={17} aria-hidden="true" />
            Nuevo inmueble
          </button>
        )}
      </header>
      <section
        aria-label="Filtros de inmuebles"
        className="grid min-w-0 gap-3 rounded-xl border border-slate-200 bg-white p-4 @min-[33rem]:grid-cols-2 @min-[60rem]:grid-cols-[minmax(15rem,1fr)_10rem_16rem_14rem]">
        <label className="grid min-w-0 gap-1.5 text-sm font-semibold text-slate-700">
          Buscar inmueble
          <span className="relative">
            <Search
              size={17}
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
            />
            <SearchInput
              ariaLabel="Buscar inmueble"
              placeholder="Nombre, código, ciudad o dirección"
              value={properties.search}
              onChange={properties.setSearch}
              className="h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white pl-10 pr-3 text-base font-normal text-slate-900 placeholder:text-slate-500 focus:border-emerald-700 focus:outline-2 focus:outline-emerald-700"
            />
          </span>
        </label>
        <label className={filterLabelClass}>
          Estado
          <span className="relative">
            <SelectField
              value={properties.status}
              ariaLabel="Estado"
              onChange={value => {
                if (value === 'inactive') setResultFilter('any');
                properties.handleStatusChange(
                  value === 'inactive' || value === 'all' ? value : 'active',
                );
              }}
              options={[
                { value: 'active', label: 'Activos' },
                { value: 'inactive', label: 'Dados de baja' },
                { value: 'all', label: 'Todos' },
              ]}
              className={selectClass}
            />
            <ChevronDown
              size={16}
              aria-hidden="true"
              className={chevronClass}
            />
          </span>
        </label>
        <label className={filterLabelClass}>
          Operatividad
          <span className="relative">
            <select
              aria-label="Filtrar por operatividad"
              className={
                selectClass + ' disabled:bg-slate-50 disabled:text-slate-500'
              }
              disabled={!hasIndicators}
              value={filter}
              onChange={event => setResultFilter(event.target.value)}>
              <option value="any">Todos</option>
              {canFilterDown && (
                <option value="down">Con equipos inoperativos</option>
              )}
              <option value="rated">Con evaluación</option>
              <option value="missing">Sin evaluación</option>
            </select>
            <ChevronDown size={16} aria-hidden className={chevronClass} />
          </span>
        </label>
        <label className={filterLabelClass}>
          Ordenar por
          <span className="relative">
            <SelectField
              value={properties.operabilityOrder}
              ariaLabel="Ordenar por"
              onChange={properties.setOperabilityOrder}
              options={[
                { value: '', label: 'Nombre (A–Z)' },
                { value: 'asc', label: 'Menor operatividad' },
                { value: 'desc', label: 'Mayor operatividad' },
              ]}
              className={selectClass}
            />
            <ChevronDown
              size={16}
              aria-hidden="true"
              className={chevronClass}
            />
          </span>
        </label>
      </section>
      <Alert>{properties.errorMessage}</Alert>
      {properties.operabilityUnavailable ? (
        <Alert>No se pudo consultar la operatividad del inmueble.</Alert>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 text-sm text-slate-700">
        <span className="font-semibold" aria-live="polite">
          {properties.isLoading
            ? 'Cargando…'
            : items.length + (items.length === 1 ? ' inmueble' : ' inmuebles')}
        </span>
        <div
          role="group"
          aria-label="Vista"
          className="ml-auto flex rounded-lg border border-slate-200 bg-white p-1">
          {['Galería', 'Lista'].map((label, i) => {
            const Icon = i ? List : LayoutGrid;
            return (
              <button
                key={label}
                type="button"
                aria-pressed={list === !!i}
                onClick={() => setList(!!i)}
                className="flex items-center gap-1.5 rounded-md px-3 py-2 hover:bg-slate-50 aria-pressed:bg-emerald-50 aria-pressed:font-semibold aria-pressed:text-emerald-900">
                <Icon aria-hidden size={16} />
                {label}
              </button>
            );
          })}
        </div>
      </div>
      <PropertiesGrid
        list={list}
        items={items}
        isLoading={properties.isLoading}
        operability={properties.operability}
      />

      {canCreate && (
        <PropertyDrawer
          open={isDrawerOpen}
          onClose={() => setIsDrawerOpen(false)}
          onSaveSuccess={prop => properties.addPropertyToList(prop)}
        />
      )}
    </div>
  );
}

export default function AdminPropertiesPage() {
  return (
    <Suspense
      fallback={
        <div className="grid min-h-[400px] place-items-center gap-3">
          <div className="h-9 w-9 animate-spin rounded-full border-[3px] border-[#bdd2d0] border-t-emerald-800" />
          <p className="text-sm text-slate-500 font-medium">
            Cargando inmuebles...
          </p>
        </div>
      }>
      <AdminPropertiesContent />
    </Suspense>
  );
}
