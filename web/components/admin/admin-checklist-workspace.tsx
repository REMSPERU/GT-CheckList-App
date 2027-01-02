'use client';

import { SearchableSelect } from '@/components/ui/select-field';
import { LoadingPanel, RequestStatus } from '@/components/ui/request-status';
import { Fragment, Suspense, useCallback, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { getGemaPermissions } from '../../../types/gema-role';
import { ComponentButtons } from './checklist-component-picker';
import {
  categoryName,
  componentLabel,
  splitParent,
  SPLIT_TYPES,
} from '@/lib/checklist-components';
import { ChecklistQuestionGroups } from '@/components/admin/checklist-question-groups';
import { ChecklistQrAlerts } from '@/components/admin/checklist-qr-alerts';
import { PortfolioActivity } from './portfolio-activity';
import { HourSelection } from './response-timeline';
import { PortfolioInspections } from './portfolio-inspections';
import portfolio from './checklist-portfolio.module.css';
import { ArrowLeft } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { SearchInput } from '@/components/ui/search-input';
import {
  type AdminChecklistTab,
  RESPONSE_PAGE_SIZE,
  useAdminChecklist,
} from '@/hooks/admin/use-admin-checklist';

import type { AdminEquipmentTypeRow, AdminPropertyRow } from '@/types/admin';
import { shiftDay, earliestChecklistDate } from '@/lib/checklist-period';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { useChecklistReport, useLimaDay } from '@/hooks/use-checklist-report';
import { fetchAllPropertyEquipos } from '@/services/admin/property-assets';
import { ResponseOrder } from './response-order';
import { FilterPicker } from '@/components/ui/filter-picker';
import { Frame, SearchBox } from './checklist-review';
import { HistoryPager } from './history-controls';
import { ReportPeriodControls } from './report-period-controls';
import { ResponseEvidencePreview } from './response-evidence-preview';
import operation from './operation-history.module.css';
import r from './property-responses.module.css';
import review from './checklist-review.module.css';

const GlobalCalendar = dynamic(() => import('./global-calendar'), {
  loading: () => <LoadingPanel>Cargando calendario…</LoadingPanel>,
});
const GlobalSchedules = dynamic(() => import('./global-schedules'), {
  loading: () => <LoadingPanel>Cargando configuración…</LoadingPanel>,
});
const PropertySchedules = dynamic(() => import('./property-schedules'), {
  loading: () => <LoadingPanel>Cargando programaciones…</LoadingPanel>,
});
const ExtraordinaryChecklists = dynamic(
  () => import('./extraordinary-checklists'),
  { loading: () => <LoadingPanel>Cargando inspecciones…</LoadingPanel> },
);
const ChecklistCompliance = dynamic(() => import('./checklist-compliance'), {
  loading: () => (
    <LoadingPanel variant="chart">Cargando cumplimiento…</LoadingPanel>
  ),
});

const SECTION_ROUTES: Record<AdminChecklistTab, string> = {
  compliance: '/admin/checklist/cumplimiento',
  responses: '/admin/checklist/respuestas',
  questions: '/admin/checklist/preguntas',
  schedule: '/admin/checklist/configuracion',
  inspections: '/admin/checklist/extraordinarios',
  calendar: '/admin/checklist/calendario',
};

const REVIEW_STATUS_OPTIONS = [
  { value: 'all', label: 'Todas las respuestas' },
  { value: 'observed', label: 'Con observaciones' },
  { value: 'photos', label: 'Con fotos' },
];

const ChecklistTracking = dynamic(() => import('./tracking-monthly'), {
  loading: () => (
    <LoadingPanel variant="chart">Cargando seguimiento…</LoadingPanel>
  ),
});
const labels: Record<AdminChecklistTab, string> = {
  compliance: 'Cumplimiento',
  responses: 'Respuestas',
  inspections: 'Inspecciones extraordinarias',
  calendar: 'Calendario',
  schedule: 'Configuración',
  questions: 'Configuración',
};

function canOpen(
  tab: AdminChecklistTab,
  role: Parameters<typeof getGemaPermissions>[0],
) {
  if (tab === 'responses') return true;
  if (tab === 'questions')
    return role !== 'TECNICO' && role !== 'AUDITOR' && role !== 'PROVEEDOR';
  return getGemaPermissions(role).canScheduleChecklists;
}

function Filter({
  value,
  options,
  noun,
  onChange,
  required,
}: {
  value: string;
  options: { value: string; label: string }[];
  noun: string;
  onChange: (value: string) => void;
  required?: boolean;
}) {
  const [all, ...choices] = options;
  return (
    <FilterPicker
      className={r.picker}
      label={'Filtrar por ' + noun}
      noun={noun}
      allLabel={all.label}
      required={required}
      options={choices.map(o => ({ key: o.value, name: o.label }))}
      value={value === all.value ? '' : value}
      onChange={key => onChange(key || all.value)}
    />
  );
}

function PropertyManagement({
  property,
  types,
  inspections,
}: {
  property: AdminPropertyRow;
  types: AdminEquipmentTypeRow[];
  inspections: boolean;
}) {
  const request = useCallback(
    (signal: AbortSignal) =>
      fetchAllPropertyEquipos(getSupabaseClient(), property.id, signal),
    [property.id],
  );
  const { state, refresh } = useChecklistReport(request, false);
  if (state?.error)
    return (
      <p role="alert" className={r.failure}>
        No se pudieron cargar los activos.{' '}
        <button onClick={refresh}>Reintentar</button>
      </p>
    );
  if (!state?.report) return <LoadingPanel>Cargando activos…</LoadingPanel>;
  return inspections ? (
    <ExtraordinaryChecklists
      global
      propertyId={property.id}
      assets={state.report}
      types={types}
    />
  ) : (
    <PropertySchedules property={property} assets={state.report} />
  );
}

function AdminChecklistContent({
  routeTab: activeTab,
}: {
  routeTab: AdminChecklistTab;
}) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const { user } = useAdminSession();

  const today = useLimaDay();
  const globalSchedule =
    activeTab === 'schedule' && !searchParams.get('inmueble');
  const checklist = useAdminChecklist(activeTab, undefined, globalSchedule);
  const showDaily = user?.role === 'SUPERADMIN' || user?.role === 'AUDITOR';
  const daily =
    showDaily && activeTab === 'compliance'
      ? pathname === '/admin/checklist/seguimiento' ||
        user?.role === 'AUDITOR' ||
        searchParams.get('seguimiento')
      : null;
  const params = new URLSearchParams(searchParams.toString());
  const [open, setOpen] = useState(params.get('respuesta') ?? '');
  params.delete('respuesta');
  params.delete('incidencia');
  params.delete('senal');
  const detailReturnTo =
    pathname + (params.size ? '?' + params.toString() : '');
  const siteId = searchParams.get('inmueble') ?? '';
  const property = checklist.properties.find(p => p.id === siteId);
  const inspections = activeTab === 'inspections';

  function chooseSite(id: string, create = false) {
    const query = new URLSearchParams(searchParams.toString());
    for (const key of ['inmueble', 'inspeccion', 'nueva', 'schedEqType'])
      query.delete(key);
    if (id) query.set('inmueble', id);
    if (create) query.set('nueva', '1');
    router.push(
      SECTION_ROUTES[activeTab] + (query.size ? '?' + query.toString() : ''),
      { scroll: false },
    );
  }
  const [questionSearch, setQuestionSearch] = useState('');
  const [newQuestionText, setNewQuestionText] = useState('');
  const [newQuestionOrder, setNewQuestionOrder] = useState('1');
  const [newQuestionWeight, setNewQuestionWeight] = useState('1');
  const [newQuestionIsActive, setNewQuestionIsActive] = useState(true);
  const split = splitParent(checklist.equipmentTypes);
  const categories = checklist.equipmentTypes.filter(
    type => !split || !SPLIT_TYPES.includes(type.id),
  );
  const categoryId = (id: string) =>
    split && SPLIT_TYPES.includes(id) ? split.id : id;
  const equipmentOptions = [
    { value: '', label: 'Tipo de activo' },
    ...categories.map(item => ({
      value: item.id,
      label: `${item.systemId ? item.systemName + ' · ' : ''}${categoryName(item.nombre)}${
        item.frecuencia ? ` · ${item.frecuencia}` : ''
      }`,
    })),
  ];
  const splitComponents = checklist.equipmentTypes.filter(type =>
    SPLIT_TYPES.includes(type.id),
  );
  const selectedType = checklist.selectedQuestionEquipmentType;
  const showSplitOptions =
    split &&
    splitComponents.length > 0 &&
    categoryId(selectedType) === split.id;
  const selectQuestionType = (id: string) => {
    if (
      id === selectedType ||
      checklist.creatingQuestion ||
      checklist.savingQuestionId
    )
      return;
    setQuestionSearch('');
    setNewQuestionText('');
    setNewQuestionOrder('1');
    setNewQuestionWeight('1');
    setNewQuestionIsActive(true);
    checklist.handleQuestionEquipmentTypeChange(id);
  };
  const selectedBuilding = checklist.selectedBuildingName;
  const buildingOptions = [
    { value: '', label: 'Todos los inmuebles' },
    ...checklist.responseFilterOptions.buildings,
    ...(selectedBuilding &&
    !checklist.responseFilterOptions.buildings.some(
      o => o.value === selectedBuilding,
    )
      ? [{ value: selectedBuilding, label: selectedBuilding }]
      : []),
  ];
  const systems = new Map<string, string>();
  for (const type of checklist.equipmentTypes) {
    if (type.systemId) systems.set(type.systemId, type.systemName);
  }
  const specialtyOptions = [
    { value: '', label: 'Todas las categorías' },
    ...Array.from(systems, ([value, label]) => ({ value, label })).sort(
      (a, b) => a.label.localeCompare(b.label, 'es'),
    ),
  ];
  const responseEquipmentOptions = equipmentOptions.filter(
    option =>
      !option.value ||
      !checklist.responseEquipmentTypeIds ||
      checklist.responseEquipmentTypeIds.includes(option.value),
  );
  const scheduleListPropertyOptions = [
    {
      value: '',
      label: 'Todos los inmuebles',
    },
    ...checklist.properties.map(item => ({ value: item.id, label: item.name })),
  ];
  const visibleQuestionGroups = checklist.groupedQuestions.filter(group => {
    const term = questionSearch.trim().toLocaleLowerCase('es');
    if (!term) return true;

    return [
      group.systemName,
      group.equipmentName,
      ...group.questions.map(question => question.pregunta),
    ].some(value => value.toLocaleLowerCase('es').includes(term));
  });

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 px-4 py-6 lg:px-8">
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">
        Checklists
      </h1>
      <nav
        aria-label="Secciones de checklists"
        className={
          operation.tabs +
          ' flex-wrap !gap-y-0 border-b border-slate-200 max-sm:!grid max-sm:grid-cols-2 max-sm:!gap-x-4 max-sm:text-center max-sm:items-stretch max-sm:[&_a]:content-center'
        }>
        {user?.role === 'AUDITOR' && (
          <Link
            href="/admin/checklist/seguimiento"
            aria-current={daily ? 'page' : undefined}>
            Seguimiento
          </Link>
        )}
        {(Object.keys(labels) as AdminChecklistTab[]).map(tab => {
          if (
            !user ||
            !canOpen(tab, user.role) ||
            (tab === 'questions' && user.role === 'SUPERADMIN')
          )
            return null;
          return (
            <Fragment key={tab}>
              <Link
                className={
                  tab === 'inspections' ? 'max-sm:col-span-2' : undefined
                }
                scroll={false}
                href={SECTION_ROUTES[tab]}
                aria-current={!daily && tab === activeTab ? 'page' : undefined}>
                {labels[tab]}
              </Link>
              {showDaily && tab === 'compliance' && (
                <Link
                  scroll={false}
                  href="/admin/checklist/seguimiento"
                  aria-current={daily ? 'page' : undefined}>
                  Seguimiento
                </Link>
              )}
            </Fragment>
          );
        })}
      </nav>
      <Alert>{checklist.errorMessage}</Alert>
      <Alert variant="success">{checklist.successMessage}</Alert>
      {activeTab === 'compliance' ? (
        daily ? (
          <section className={review.view}>
            <ChecklistTracking
              key={(user?.id ?? '') + ':' + (searchParams.get('caso') ?? '')}
              auditor={user?.role === 'AUDITOR'}
              initial={searchParams.get('buscar') || ''}
              cutoff={searchParams.get('cutoff') || ''}
              change={updates => {
                const next = new URLSearchParams(searchParams.toString());
                for (const [k, v] of Object.entries(updates))
                  if (v) next.set(k, v);
                  else next.delete(k);
                router.push(pathname + '?' + next.toString(), {
                  scroll: false,
                });
              }}
            />
          </section>
        ) : (
          <ChecklistCompliance />
        )
      ) : activeTab === 'responses' ? (
        <section className={review.view}>
          <ChecklistQrAlerts />

          <ReportPeriodControls
            from={checklist.fromDay}
            to={checklist.toDay}
            onRange={checklist.setResponseDates}
            min={earliestChecklistDate}
            max={today}
            shortcutsLabel="Período de respuestas"
            shortcuts={[0, 1, 7, 15, 30, 90].map(n => {
              const from = n ? shiftDay(today, 1 - n) : '';
              const to = n ? today : '';
              return (
                <button
                  type="button"
                  key={n}
                  aria-pressed={
                    from === checklist.fromDay && to === checklist.toDay
                  }
                  onClick={() => checklist.setResponseDates(from, to)}>
                  {n === 0 ? 'Todo' : n === 1 ? 'Hoy' : n + ' días'}
                </button>
              );
            })}
          />
          <div className={r.toolbar + ' max-sm:[&>:last-child]:col-span-full'}>
            <SearchBox
              live
              value={checklist.responseSearch}
              onChange={checklist.handleResponseSearchChange}
              placeholder="Buscar activo, código o frecuencia"
            />
            <Filter
              noun="inmueble"
              options={buildingOptions}
              value={checklist.selectedBuildingName}
              onChange={checklist.handleBuildingNameChange}
            />
            <Filter
              noun="categoría"
              options={specialtyOptions}
              value={checklist.responseSystemId}
              onChange={checklist.handleResponseSystemChange}
            />
            <Filter
              noun="tipo de activo"
              options={responseEquipmentOptions}
              value={categoryId(checklist.selectedEquipmentType)}
              onChange={checklist.handleEquipmentTypeChange}
            />
          </div>
          <PortfolioActivity checklist={checklist} back={detailReturnTo} />
          <div className={r.list}>
            <Frame>
              <div className={r.inboxHeader}>
                <div className={r.caption}>
                  <h3>Respuestas</h3>
                  {checklist.submittedHour !== null && (
                    <HourSelection
                      hour={checklist.submittedHour}
                      clear={() =>
                        checklist.selectActivity(checklist.submittedDay, null)
                      }
                    />
                  )}
                  <span>{checklist.responseTotal.toLocaleString('es-PE')}</span>
                </div>
                <div className={r.controls}>
                  <Filter
                    noun="estado"
                    options={REVIEW_STATUS_OPTIONS}
                    value={checklist.responseReviewStatus}
                    onChange={checklist.handleResponseReviewStatusChange}
                  />
                  <ResponseOrder
                    value={checklist.responseOrder}
                    onChange={checklist.changeOrder}
                  />
                </div>
              </div>
              <div className={r.results} aria-busy={checklist.isLoading}>
                {checklist.isLoading ? (
                  <RequestStatus centered>Cargando respuestas…</RequestStatus>
                ) : !checklist.responses.length ? (
                  <div className={review.empty}>
                    No se encontraron respuestas.
                    {checklist.responsePage > 1 && (
                      <button
                        className={r.reset}
                        onClick={() => checklist.setResponsePage(1)}>
                        Volver a la primera página
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    <ResponseEvidencePreview
                      items={checklist.responses}
                      byScore={
                        !!checklist.responseOrder &&
                        checklist.responseOrder !== 'oldest'
                      }
                      sameDay={
                        !!checklist.submittedDay ||
                        (!!checklist.fromDay &&
                          checklist.fromDay === checklist.toDay)
                      }
                      open={open}
                      onSelect={setOpen}
                      location={!!user?.is_active && user.role === 'SUPERADMIN'}
                      returnTo={detailReturnTo}
                    />
                    <HistoryPager
                      count={checklist.responseTotal}
                      page={checklist.responsePage - 1}
                      size={RESPONSE_PAGE_SIZE}
                      go={i => checklist.setResponsePage(i + 1)}
                      label="respuestas"
                    />
                  </>
                )}
              </div>
            </Frame>
          </div>
        </section>
      ) : activeTab === 'questions' ? (
        <section className="grid gap-4">
          <div className="grid grid-cols-[minmax(240px,1fr)_minmax(240px,1fr)_auto] items-end gap-3 max-[900px]:grid-cols-1">
            <label className="grid gap-1.5 text-sm font-bold text-slate-600">
              Tipo de activo
              <SearchableSelect
                clearable
                value={categoryId(selectedType)}
                disabled={
                  checklist.creatingQuestion || !!checklist.savingQuestionId
                }
                options={equipmentOptions}
                onChange={id => {
                  const parent = split?.id === id;
                  selectQuestionType(
                    parent && splitComponents.length
                      ? splitComponents[0].id
                      : id,
                  );
                }}
                placeholder="Seleccionar tipo de activo"
                ariaLabel="Filtrar preguntas por tipo de activo"
              />
            </label>
            <label className="grid gap-1.5 text-sm font-bold text-slate-600">
              Buscar configuración
              <SearchInput
                value={questionSearch}
                onChange={setQuestionSearch}
                placeholder="Pregunta, sistema o activo"
                ariaLabel="Buscar preguntas de checklist"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                className="min-h-11 rounded-xl bg-slate-100 px-3 text-xs font-black text-slate-700 hover:bg-slate-200"
                type="button"
                onClick={() => checklist.setAllQuestionGroupsExpanded(true)}>
                Expandir todo
              </button>
              <button
                className="min-h-11 rounded-xl bg-slate-100 px-3 text-xs font-black text-slate-700 hover:bg-slate-200"
                type="button"
                onClick={() => checklist.setAllQuestionGroupsExpanded(false)}>
                Contraer todo
              </button>
            </div>
          </div>
          {showSplitOptions && (
            <ComponentButtons
              selected={selectedType}
              disabled={
                checklist.creatingQuestion || !!checklist.savingQuestionId
              }
              items={[
                ...splitComponents.map(type => ({
                  id: type.id,
                  label: componentLabel(type.nombre),
                })),
                ...(split
                  ? [{ id: split.id, label: 'Sin subcomponentes' }]
                  : []),
              ]}
              onSelect={selectQuestionType}
            />
          )}
          <section className="grid gap-3 rounded-[22px] border border-emerald-900/15 bg-[linear-gradient(120deg,#f0fdf4,#ffffff)] p-4 shadow-[0_12px_32px_rgba(15,23,42,0.06)]">
            <div>
              <p className="m-0 text-xs font-black uppercase tracking-[0.16em] text-emerald-800">
                Nueva pregunta
              </p>
              <p className="m-0 mt-1 text-sm font-semibold text-slate-600">
                Crea preguntas para el tipo de activo seleccionado. Estarán
                disponibles para todos sus equipos en cada inmueble.
              </p>
            </div>
            <div className="grid grid-cols-[minmax(260px,1fr)_90px_120px_auto_auto] items-end gap-3 max-[960px]:grid-cols-2 max-[640px]:grid-cols-1">
              <label className="grid gap-1.5 text-sm font-bold text-slate-700">
                Pregunta
                <input
                  className="min-h-11 rounded-[10px] border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                  value={newQuestionText}
                  onChange={event => setNewQuestionText(event.target.value)}
                  placeholder="Ej. Verificar presión de trabajo"
                  disabled={!checklist.selectedQuestionEquipmentType}
                />
              </label>
              <label className="grid gap-1.5 text-sm font-bold text-slate-700">
                Orden
                <input
                  className="min-h-11 rounded-[10px] border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                  type="number"
                  min="1"
                  value={newQuestionOrder}
                  onChange={event => setNewQuestionOrder(event.target.value)}
                  disabled={!checklist.selectedQuestionEquipmentType}
                />
              </label>
              <label className="grid gap-1.5 text-sm font-bold text-slate-700">
                Peso (%)
                <input
                  className="min-h-11 rounded-[10px] border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={newQuestionWeight}
                  onChange={event => setNewQuestionWeight(event.target.value)}
                  disabled={!checklist.selectedQuestionEquipmentType}
                />
              </label>
              <label className="flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700">
                <input
                  className="h-5 w-5 accent-emerald-700"
                  type="checkbox"
                  checked={newQuestionIsActive}
                  onChange={event =>
                    setNewQuestionIsActive(event.target.checked)
                  }
                  disabled={!checklist.selectedQuestionEquipmentType}
                />
                Visible
              </label>
              <button
                className="min-h-11 rounded-xl bg-emerald-800 px-4 text-sm font-black text-white shadow-[0_10px_20px_rgba(6,95,70,0.18)] hover:bg-emerald-900 disabled:cursor-not-allowed disabled:bg-slate-300"
                type="button"
                disabled={
                  !checklist.selectedQuestionEquipmentType ||
                  checklist.creatingQuestion
                }
                onClick={() =>
                  void checklist
                    .handleCreateQuestion({
                      pregunta: newQuestionText,
                      orden: newQuestionOrder,
                      ponderado: newQuestionWeight,
                      activa: newQuestionIsActive,
                    })
                    .then(created => {
                      if (!created) return;
                      setNewQuestionText('');
                      setNewQuestionWeight('1');
                      setNewQuestionOrder('1');
                      setNewQuestionIsActive(true);
                    })
                }>
                {checklist.creatingQuestion ? 'Creando...' : 'Crear pregunta'}
              </button>
            </div>
            {!checklist.selectedQuestionEquipmentType ? (
              <small className="font-bold text-amber-800">
                Selecciona un tipo de activo para habilitar la creación.
              </small>
            ) : null}
          </section>
          <ChecklistQuestionGroups
            questions={checklist.questions}
            groups={visibleQuestionGroups}
            splitParentId={selectedType ? undefined : split?.id}
            expandedGroups={checklist.expandedQuestionGroups}
            savingQuestionId={checklist.savingQuestionId}
            isLoading={checklist.isLoading}
            onToggleGroup={checklist.toggleQuestionGroup}
            onUpdateQuestion={checklist.updateQuestionDraft}
            onSaveQuestion={checklist.handleSaveQuestion}
          />
        </section>
      ) : globalSchedule ? (
        <section className={review.view}>
          <GlobalSchedules
            types={checklist.equipmentTypes}
            open={id => chooseSite(id)}
          />
        </section>
      ) : activeTab === 'schedule' || inspections ? (
        <section className={review.view}>
          <div className={r.controls}>
            {siteId ? (
              <button
                className={portfolio.outline}
                onClick={() => chooseSite('')}>
                <ArrowLeft size={15} />
                {inspections ? 'Agenda general' : 'Configuración'}
              </button>
            ) : (
              <span className="text-sm font-semibold">Inmueble</span>
            )}
            <Filter
              options={scheduleListPropertyOptions}
              value={siteId}
              noun="inmueble"
              onChange={chooseSite}
            />
          </div>
          {checklist.loadingCatalogs ? (
            <LoadingPanel variant="cards">Cargando inmuebles…</LoadingPanel>
          ) : property ? (
            <PropertyManagement
              key={property.id}
              property={property}
              types={checklist.equipmentTypes}
              inspections={inspections}
            />
          ) : siteId ? (
            <p role="alert">Inmueble no disponible.</p>
          ) : inspections ? (
            <PortfolioInspections
              properties={checklist.properties}
              open={id => chooseSite(id, true)}
            />
          ) : null}
        </section>
      ) : (
        <GlobalCalendar />
      )}
    </div>
  );
}

export function AdminChecklistRoutePage({
  activeTab,
  tracking = false,
}: {
  activeTab: AdminChecklistTab;
  tracking?: boolean;
}) {
  const { user } = useAdminSession();
  if (!user?.is_active) return null;
  if (
    !canOpen(activeTab, user.role) &&
    !(tracking && activeTab === 'compliance' && user.role === 'AUDITOR')
  )
    return null;
  return (
    <Suspense
      fallback={
        <div className="p-4 sm:p-8">
          <LoadingPanel>Cargando checklist…</LoadingPanel>
        </div>
      }>
      <AdminChecklistContent routeTab={activeTab} />
    </Suspense>
  );
}
