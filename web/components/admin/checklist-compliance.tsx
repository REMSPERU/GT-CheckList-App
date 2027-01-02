'use client';

import { portfolioStaff } from '@/modules/checklists/repositories/reports';

import { statuses } from '@/modules/checklists/domain/compliance';

import { LoadingPanel, RequestStatus } from '@/components/ui/request-status';
import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { PortfolioChecklistTypes } from './portfolio-checklist-types';
import {
  SearchableMultiSelectField,
  type MultiSelectOption,
} from '@/components/ui/searchable-multi-select-field';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { PortfolioHistory } from './portfolio-history';
import styles from './checklist-portfolio.module.css';
import { useChecklistReport, useLimaDay } from '@/hooks/use-checklist-report';
import {
  startOfFortnight,
  readPeriod,
  shiftDay as shift,
  validDay as isDate,
} from '@/lib/checklist-period';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { RotateCw } from 'lucide-react';

import { FilterPicker } from '@/components/ui/filter-picker';
import { CompliancePeriodControls } from './compliance-period-controls';
import { SummaryRing } from './checklist-summary';
import { done, total as count } from '@/lib/checklist-overview';
import op from './operation-views.module.css';
import overview from './checklist-overview.module.css';
import review from './checklist-review.module.css';
import r from './property-responses.module.css';
import { getSupabaseClient } from '@/lib/supabase-browser';
import {
  complianceStatuses,
  getChecklistCompliance,
} from '@/services/admin/checklist-compliance.service';

import { card, control, frequencies, type Change } from './compliance-display';
import { DailyChart, Breakdown, Results } from './compliance-breakdown';
function StaffPicker({
  technician = false,
  values,
  change,
}: {
  technician?: boolean;
  values: string[];
  change: (ids: string[]) => void;
}) {
  const role = technician ? 'técnicos' : 'auditores';
  const [options, setOptions] = useState<MultiSelectOption[] | null>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    async function load() {
      const { data, error } = await portfolioStaff(technician, ctrl.signal);
      if (!ctrl.signal.aborted)
        setOptions(
          error
            ? null
            : (data ?? []).map((a: { id: string; name: string }) => ({
                value: a.id,
                label: a.name,
              })),
        );
    }
    void load().catch(() => {
      if (!ctrl.signal.aborted) setOptions(null);
    });
    return () => ctrl.abort();
  }, [attempt, technician]);
  if (options === undefined)
    return <RequestStatus>Cargando {role}…</RequestStatus>;
  if (!options)
    return (
      <button
        type="button"
        className="text-sm text-slate-600"
        onClick={() => {
          setOptions(undefined);
          retry(v => v + 1);
        }}>
        Reintentar carga de {role}
      </button>
    );
  return (
    <div className="min-w-0">
      <SearchableMultiSelectField
        groupSelection
        selectionNoun={role}
        placeholder={'Todos los ' + role}
        ariaLabel={technician ? 'Técnicos' : 'Auditores'}
        values={values}
        options={options.concat(
          values
            .filter(id => !options.some(o => o.value === id))
            .map(value => ({
              value,
              label: technician
                ? 'Técnico sin asignación'
                : 'Auditor sin asignación',
            })),
        )}
        onChange={change}
      />
    </div>
  );
}

export default function ChecklistCompliance({
  propertyId,
}: {
  propertyId?: string;
}) {
  const params = useSearchParams();
  const router = useRouter(),
    path = usePathname();
  const admin = useAdminSession().user?.role === 'SUPERADMIN';
  const raw = admin && !propertyId ? params.get('auditores') : null;
  const auditors = useMemo(
    () => [
      ...new Set(
        raw
          ?.split(',')
          .filter(value =>
            /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value),
          ),
      ),
    ],
    [raw],
  );
  const techRaw = admin && !propertyId ? params.get('tecnicos') : null;
  const technicians = useMemo(
    () => [
      ...new Set(
        techRaw
          ?.split(',')
          .filter(value =>
            /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value),
          ),
      ),
    ],
    [techRaw],
  );
  if (propertyId) return <Report propertyId={propertyId} />;
  const history = params.get('historial') === '1';
  function change(updates: Record<string, string>) {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(updates))
      if (value) next.set(key, value);
      else next.delete(key);
    next.delete('resultsPage');
    router.push(path + '?' + next.toString(), { scroll: false });
  }
  function staffChange(key: string, ids: string[]) {
    change({
      [key]: ids.join(','),
      site: '',
      system: '',
      day: '',
      result: '',
      code: '',
      fila: '',
      pagina: '',
      regreso: '',
    });
  }
  const staff = admin && (
    <>
      <StaffPicker
        values={auditors}
        change={ids => staffChange('auditores', ids)}
      />
      <StaffPicker
        technician
        values={technicians}
        change={ids => staffChange('tecnicos', ids)}
      />
    </>
  );
  return (
    <section className={review.view}>
      <header className={styles.bar}>
        <div className={styles.segments}>
          <button
            aria-pressed={!history}
            onClick={() => change({ historial: '', regreso: '' })}>
            Resumen
          </button>
          <button
            aria-pressed={history}
            onClick={() => change({ historial: '1', regreso: '' })}>
            Historial de cierres
          </button>
        </div>
      </header>
      {history && staff && (
        <div className="grid gap-3 sm:grid-cols-2">{staff}</div>
      )}
      {history ? (
        <PortfolioHistory
          technicians={technicians}
          auditors={auditors}
          params={new URLSearchParams(params.toString())}
          change={change}
        />
      ) : (
        <Report staff={staff} auditors={auditors} technicians={technicians} />
      )}
    </section>
  );
}

function reportScope(query: string): string {
  const criteria = new URLSearchParams(query);
  criteria.delete('resultsPage');
  return criteria.toString();
}

function Report({
  staff,
  technicians,
  propertyId,
  auditors,
}: {
  propertyId?: string;
  auditors?: string[];
  technicians?: string[];
  staff?: React.ReactNode;
}) {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const query = params.toString();
  const today = useLimaDay();
  const requested = Number(params.get('resultsPage'));
  const page =
    Number.isInteger(requested) && requested >= 1 && requested <= 1000000
      ? requested
      : 1;
  const batch = propertyId ? page : 1;
  const scope = useMemo(() => reportScope(query), [query]);
  const period = useMemo(
    () => readPeriod(new URLSearchParams(scope), today),
    [scope, today],
  );
  const filters = useMemo(() => {
    const search = new URLSearchParams(scope);
    const param = (key: string) => search.get(key) ?? '';
    const cutoff = param('cutoff');
    const to = propertyId
      ? period.to
      : isDate(cutoff) && cutoff <= today && cutoff >= '2000-01-01'
        ? cutoff
        : today;

    // Preserve earlier fortnight bookmarks. The portfolio RPC accepts at most 31 calendar days.
    const from = propertyId
      ? period.from
      : param('range') === 'custom' && period.from >= shift(to, -30)
        ? period.from
        : ['day', '7', '15', '30'].includes(param('range'))
          ? period.from
          : startOfFortnight(to);
    const rawDay = param('day');
    const day = isDate(rawDay) && rawDay >= from && rawDay <= to ? rawDay : '';
    const result = param('result');
    const status = Object.hasOwn(complianceStatuses, result) ? result : '';
    const id = (value: string) =>
      /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value) ? value : '';
    return {
      from,
      to,
      auditors,
      technicians,
      property: propertyId || id(param('site')),
      system: propertyId
        ? id(param('especialidadCierre')) || id(param('system'))
        : id(param('system')),
      assetType: propertyId ? id(param('tipoCierre')) : '',
      status,
      frequency: Object.hasOwn(frequencies, param('frequency'))
        ? param('frequency')
        : '',
      day,
      code: param('code').trim().slice(0, 80),
      page: batch,
    };
  }, [scope, propertyId, today, period, batch, auditors, technicians]);
  const [updating, setUpdating] = useState(false);
  const request = useCallback(
    async (signal: AbortSignal) => {
      try {
        return await getChecklistCompliance(
          getSupabaseClient(),
          filters,
          AbortSignal.any([signal, AbortSignal.timeout(30000)]),
          !!propertyId,
        );
      } finally {
        if (!signal.aborted) setUpdating(false);
      }
    },
    [filters, propertyId],
  );
  const { state, previousReport, refresh } = useChecklistReport(
    request,
    propertyId && filters.to === today ? true : 'global',
  );
  const waiting = !propertyId && !state && !!previousReport;
  const report = state?.report ?? (waiting ? previousReport : undefined);
  const focusDetails = useRef(false);
  useEffect(() => {
    if (state?.report && focusDetails.current) {
      focusDetails.current = false;
      const details = document.getElementById('compliance-details');
      details?.focus({ preventScroll: !propertyId });
      if (!propertyId && details) {
        const top = details.getBoundingClientRect().top;
        if (top < 0 || top > window.innerHeight * 0.45)
          details.scrollIntoView({
            block: 'start',
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)')
              .matches
              ? 'instant'
              : 'smooth',
          });
      }
    }
  }, [state, page, propertyId]);
  const historyScope =
    propertyId &&
    (params.has('especialidadCierre') || params.has('tipoCierre'));
  const single = filters.from === filters.to;
  const navigate: Change = updates => {
    const next = new URLSearchParams(query);
    next.delete('resultsPage');
    for (const [key, value] of Object.entries(updates)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    router.replace(pathname + '?' + next.toString(), { scroll: false });
  };
  const change: Change = updates => {
    if (updates.resultsPage === String(page)) return;
    if (
      updates.resultsPage ||
      (propertyId && (updates.day || updates.result || updates.code))
    )
      focusDetails.current = true;
    navigate(updates);
  };
  const reset = { result: '', day: '', code: '' };
  const totals = report?.groups.reduce(
    (sum, g) => {
      for (const key of statuses) sum[key] += g[key];
      return sum;
    },
    { on_time: 0, late: 0, pending: 0, overdue: 0 },
  );
  const returnTo = query ? pathname + '?' + query : pathname;
  return (
    <div
      className={review.view + (propertyId ? '' : ' ' + styles.report)}
      aria-busy={!state || updating}>
      {!propertyId && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2>Cumplimiento</h2>
            <div className={styles.refresh}>
              {state?.time && (
                <time aria-live="polite">
                  Última actualización · {state.time}
                </time>
              )}
              <button
                type="button"
                disabled={!state || updating}
                aria-busy={updating}
                onClick={() => {
                  setUpdating(true);
                  refresh();
                }}>
                <RotateCw size={15} aria-hidden />
                Actualizar
              </button>
            </div>
          </div>

          <CompliancePeriodControls
            from={filters.from}
            to={filters.to}
            today={today}
            maxDays={31}
            onChange={params => navigate({ ...reset, ...params })}
          />
        </>
      )}
      {staff && <div className="grid gap-3 sm:grid-cols-2">{staff}</div>}
      {(waiting || (updating && state)) && (
        <RequestStatus className="text-slate-600">
          Actualizando cumplimiento…
        </RequestStatus>
      )}
      {state?.error ? (
        <div
          role="alert"
          className={
            card +
            ' flex flex-wrap items-center justify-between gap-2 p-5 text-sm'
          }>
          No se pudo consultar el cumplimiento.
          <button type="button" className={control} onClick={refresh}>
            Reintentar
          </button>
        </div>
      ) : !report || !totals ? (
        <LoadingPanel variant="chart">Cargando cumplimiento…</LoadingPanel>
      ) : (
        <>
          <div
            className={
              r.toolbar +
              ' ' +
              (historyScope
                ? '!grid-cols-1'
                : propertyId
                  ? '!grid-cols-1 sm:!grid-cols-2'
                  : '!grid-cols-1 md:!grid-cols-3')
            }>
            {!propertyId && (
              <FilterPicker
                className={r.picker}
                label="Inmueble"
                noun="inmueble"
                value={filters.property}
                allLabel={
                  !auditors?.length && !technicians?.length
                    ? 'Todos los inmuebles'
                    : report.properties.length === 1
                      ? report.properties[0].label
                      : report.properties.length
                        ? report.properties.length + ' inmuebles asignados'
                        : 'Sin inmuebles asignados'
                }
                options={report.properties.map(item => ({
                  key: item.value,
                  name: item.label,
                }))}
                onChange={site => change({ ...reset, site, system: '' })}
              />
            )}
            {!historyScope && (
              <FilterPicker
                className={r.picker}
                label="Categoría"
                noun="categoría"
                value={filters.system}
                allLabel="Todas las categorías"
                options={report.systems.map(item => ({
                  key: item.value,
                  name: item.label,
                }))}
                onChange={system => change({ ...reset, system })}
              />
            )}
            <FilterPicker
              className={r.picker}
              label="Frecuencia"
              noun="frecuencia"
              value={filters.frequency}
              allLabel="Todas las frecuencias"
              options={Object.entries(frequencies).map(([key, name]) => ({
                key,
                name,
              }))}
              onChange={frequency => change({ ...reset, frequency })}
            />
          </div>
          {!!report.contributions?.length && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
              <span className="text-slate-600">
                Checklists realizados por técnico
              </span>
              {report.contributions.map(person => (
                <span key={person.id}>
                  {person.name}{' '}
                  <strong className="ml-1 text-emerald-800">
                    {person.completed}
                  </strong>
                </span>
              ))}
            </div>
          )}
          {!count(totals) ? (
            <div className={card + ' p-6 text-sm text-slate-600'}>
              No hay checklists programados para esta selección.{' '}
            </div>
          ) : (
            <>
              {!propertyId && (
                <div
                  className={
                    op.base + ' ' + overview.dashboard + ' ' + styles.dashboard
                  }>
                  <SummaryRing
                    all={totals}
                    filter={filters.status}
                    onFilter={result => {
                      focusDetails.current = true;
                      change({ ...reset, result });
                    }}
                  />
                  <div
                    className={op.work + ' ' + overview.content}
                    inert={waiting}>
                    <Breakdown groups={report.groups} change={change} />
                  </div>
                </div>
              )}
              {!propertyId && !single && (
                <DailyChart
                  report={report}
                  filters={filters}
                  change={updates => {
                    focusDetails.current = true;
                    change(updates);
                  }}
                  completed={done(totals)}
                />
              )}
              {propertyId ? (
                <Results
                  report={report}
                  page={page}
                  filters={filters}
                  change={change}
                  propertyId={propertyId}
                  returnTo={returnTo}
                />
              ) : (
                <PortfolioChecklistTypes
                  report={report}
                  page={page}
                  filters={filters}
                  change={change}
                  returnTo={returnTo}
                />
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
