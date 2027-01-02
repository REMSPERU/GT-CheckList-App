'use client';

import { RequestStatus } from '@/components/ui/request-status';
import {
  useId,
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
} from 'react';
import { PortfolioChecklistTypes } from './portfolio-checklist-types';
import {
  SearchableMultiSelectField,
  type MultiSelectOption,
} from '@/components/ui/searchable-multi-select-field';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { PortfolioHistory } from './portfolio-history';
import styles from './checklist-portfolio.module.css';
import Link from 'next/link';
import { useChecklistReport, useLimaDay } from '@/hooks/use-checklist-report';
import {
  readPeriod,
  shiftDay as shift,
  validDay as isDate,
} from '@/lib/checklist-period';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  RotateCw,
  Search,
} from 'lucide-react';

import { HistoryPager } from './history-controls';
import { FilterPicker } from './operation-subcategory-picker';
import { CompliancePeriodControls } from './compliance-period-controls';
import { CountColumns, SummaryRing } from './checklist-summary';
import {
  done,
  total as count,
  checklistCompletion,
} from '@/lib/checklist-overview';
import { percent } from './property-metrics';
import op from './operation-views.module.css';
import overview from './checklist-overview.module.css';
import review from './checklist-review.module.css';
import r from './property-responses.module.css';
import { SelectField } from '@/components/ui/select-field';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { categoryName, componentLabel } from '@/lib/checklist-components';
import {
  propertyChecklistResponseHref,
  reportTargetHref,
  systemReportHref,
} from '@/lib/property-checklist-routes';
import {
  complianceStatuses,
  getChecklistCompliance,
  type ComplianceReport,
  type Counts,
  type Group,
  type Status,
  type ComplianceFilters,
} from '@/services/admin/checklist-compliance.service';
import results from './checklist-compliance-results.module.css';

const REPORT_BATCH = 20;
const statuses = Object.keys(complianceStatuses) as Status[];
const colors = {
  on_time: 'bg-emerald-50 text-emerald-900',
  late: 'bg-orange-50 text-orange-900',
  pending: 'bg-slate-100 text-slate-700',
  overdue: 'bg-rose-50 text-rose-800',
};
const frequencies: Record<string, string> = {
  DIARIA: 'Diaria',
  INTERDIARIA: 'Interdiaria',
  SEMANAL: 'Semanal',
  QUINCENAL: 'Quincenal',
  MENSUAL: 'Mensual',
};
const card =
  'min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm';
const control =
  'min-h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40';
const table =
  'w-full border-collapse text-left text-sm text-slate-700 [&_th]:bg-slate-50 [&_th]:text-xs [&_th]:font-bold [&_td]:px-4 [&_td]:py-3 [&_th]:px-4 [&_th]:py-3 [&_tr]:border-b [&_tr]:border-slate-100';

function dateLabel(value: string) {
  return value.slice(8, 10) + '/' + value.slice(5, 7) + '/' + value.slice(0, 4);
}

function startOfFortnight(date: string) {
  return date.slice(0, 8) + (date.slice(8) <= '15' ? '01' : '16');
}

type Change = (updates: Record<string, string>) => void;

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
      const { data, error } = await getSupabaseClient()
        .rpc(
          technician
            ? 'checklist_portfolio_technicians'
            : 'checklist_portfolio_auditors',
        )
        .abortSignal(
          AbortSignal.any([ctrl.signal, AbortSignal.timeout(20000)]),
        );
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
        <p role="status" className={card + ' p-6 text-sm'}>
          <RequestStatus>Cargando cumplimiento…</RequestStatus>
        </p>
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
function DailyChart({
  report,
  filters,
  change,
  completed,
}: {
  report: ComplianceReport;
  filters: ComplianceFilters;
  change: Change;
  completed: number;
}) {
  const days = [];
  for (let date = filters.from; date <= filters.to; date = shift(date, 1)) {
    days.push(
      report.days.find(d => d.day === date) ?? {
        day: date,
        assets: 0,
        completed: 0,
      },
    );
  }
  const max = Math.max(1, ...days.map(d => d.assets));
  const prior = completed - days.reduce((sum, d) => sum + d.completed, 0);
  return (
    <section className={styles.daily}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-base font-bold text-slate-900">
          Activos revisados por día
        </h3>
        {prior > 0 && (
          <span className="text-xs text-slate-500">
            {prior}{' '}
            {prior === 1 ? 'checklist realizado' : 'checklists realizados'}{' '}
            antes del período
          </span>
        )}
      </div>
      <div className="mt-3 flex gap-1 overflow-x-auto pb-1">
        {days.map(d => (
          <button
            type="button"
            key={d.day}
            disabled={!d.completed}
            aria-pressed={filters.day === d.day}
            onClick={() =>
              change({
                day: filters.day === d.day ? '' : d.day,
                result: '',
                code: '',
              })
            }
            className="flex min-w-8 flex-1 flex-col items-center gap-1 rounded-lg pt-1 pb-2 text-xs text-slate-700 tabular-nums enabled:hover:bg-emerald-50 aria-pressed:bg-emerald-100"
            title={
              dateLabel(d.day) +
              ' · ' +
              d.assets +
              ' activos · ' +
              d.completed +
              ' checklists'
            }
            aria-label={
              dateLabel(d.day) +
              ', ' +
              d.assets +
              ' activos, ' +
              d.completed +
              ' checklists'
            }>
            <span className="flex h-24 w-full flex-col items-center justify-end gap-1 border-b border-slate-200">
              <strong>{d.assets}</strong>
              <span
                style={{
                  height: d.assets ? Math.max(3, (72 * d.assets) / max) : 0,
                }}
                className={styles.dayBar}
              />
            </span>
            {filters.from.slice(0, 7) === filters.to.slice(0, 7)
              ? d.day.slice(8)
              : dateLabel(d.day).slice(0, 5)}
          </button>
        ))}
      </div>
    </section>
  );
}

function groupByProperty(groups: Group[]) {
  const sites = new Map<
    string,
    { name: string; counts: Counts; rows: Group[] }
  >();
  for (const row of groups) {
    const site = sites.get(row.property_id) ?? {
      name: row.property_name,
      counts: { on_time: 0, late: 0, pending: 0, overdue: 0 },
      rows: [] as Group[],
    };
    for (const status of statuses) site.counts[status] += row[status];
    site.rows.push(row);
    sites.set(row.property_id, site);
  }
  return sites;
}

function Breakdown({ groups, change }: { groups: Group[]; change: Change }) {
  const sites = [...groupByProperty(groups)].sort(
    ([, a], [, b]) =>
      checklistCompletion(b.counts) - checklistCompletion(a.counts) ||
      b.counts.overdue - a.counts.overdue ||
      a.name.localeCompare(b.name, 'es'),
  );
  return (
    <section className={styles.sheet} aria-label="Avance por inmueble">
      <div className={styles.heading}>
        <h2>Avance por inmueble</h2>
        <div className={styles.legend} aria-hidden>
          <span>Realizados</span>
          <span>Pendientes</span>
          <span>Vencidos</span>
        </div>
      </div>
      <div className={styles.bars}>
        {sites.map(([id, site]) => (
          <PropertyProgress
            key={id}
            id={id}
            site={site}
            change={change}
            initialOpen={sites.length === 1}
          />
        ))}
      </div>
    </section>
  );
}

function PropertyProgress({
  id,
  site,
  change,
  initialOpen,
}: {
  id: string;
  site: { name: string; counts: Counts; rows: Group[] };
  change: Change;
  initialOpen: boolean;
}) {
  const [expanded, setExpanded] = useState(initialOpen);
  const { name, counts, rows } = site;
  const panel = useId();
  const value = percent(checklistCompletion(counts));
  const status =
    counts.pending + ' pendientes · ' + counts.overdue + ' vencidos';
  return (
    <div className={styles.property}>
      <button
        className={styles.progress}
        type="button"
        aria-expanded={expanded}
        aria-controls={panel}
        onClick={() => setExpanded(!expanded)}>
        <strong>
          <ChevronDown size={15} aria-hidden />
          {name}
        </strong>
        <span className={styles.track} title={status}>
          <i style={{ flexGrow: done(counts) }} />
          <i style={{ flexGrow: counts.pending }} />
          <i style={{ flexGrow: counts.overdue }} />
        </span>
        <span className={styles.amount}>
          {done(counts)} de {count(counts)}
          <span className="sr-only"> realizados, {status}</span>
        </span>
        <b data-empty={!done(counts)}>{value}</b>
      </button>
      <div
        className={styles.fold}
        id={panel}
        inert={!expanded}
        aria-hidden={!expanded}>
        <div>
          <div className={styles.categories}>
            <div className={styles.categoryRow} aria-hidden>
              <span>Categoría</span>
              <span>Realizados</span>
              <span>Pendientes</span>
              <span>Vencidos</span>
              <span>Avance</span>
            </div>
            {rows.map(row => (
              <button
                type="button"
                key={row.system_id}
                className={styles.categoryRow}
                aria-label={
                  row.specialty +
                  ', ' +
                  done(row) +
                  ' de ' +
                  count(row) +
                  ' realizados, ' +
                  row.pending +
                  ' pendientes, ' +
                  row.overdue +
                  ' vencidos, ' +
                  percent(checklistCompletion(row))
                }
                onClick={() =>
                  change({
                    site: id,
                    system: row.system_id,
                    day: '',
                    result: '',
                    code: '',
                  })
                }>
                <span>{row.specialty}</span>
                <CountColumns counts={row} />
                <b data-empty={!done(row)}>
                  {percent(checklistCompletion(row))}
                </b>
                <ChevronRight size={14} aria-hidden />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Results({
  page,
  report,
  filters,
  propertyId,
  returnTo,
  change,
}: {
  report: ComplianceReport;
  page: number;
  filters: ComplianceFilters;
  propertyId: string;
  returnTo: string;
  change: Change;
}) {
  const pages = Math.max(1, Math.ceil(report.count / REPORT_BATCH));
  const items = report.items;
  const clear = { day: '', code: '', result: '' };
  return (
    <section
      id="compliance-details"
      tabIndex={-1}
      aria-label="Detalle de checklists"
      className={
        card +
        ' scroll-mt-20 focus-visible:outline-emerald-800' +
        ' ' +
        results.property
      }>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <h3 className="m-0 text-base font-bold text-slate-900">
          Checklists · {report.count.toLocaleString('es-PE')}
          {filters.day && ' · ' + dateLabel(filters.day)}
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <form
            onSubmit={e => {
              e.preventDefault();
              change({
                code: String(
                  new FormData(e.currentTarget).get('code') || '',
                ).trim(),
              });
            }}
            className="flex max-w-full items-center rounded-lg border border-slate-200">
            <input
              key={filters.code}
              name="code"
              type="search"
              aria-label="Código de activo o sistema"
              placeholder="Código de activo o sistema"
              className="min-h-10 min-w-0 px-3 text-sm"
              maxLength={80}
              defaultValue={filters.code}
            />
            <button
              type="submit"
              aria-label="Buscar activo o sistema"
              className="p-2 text-emerald-900">
              <Search size={18} />
            </button>
          </form>
          <SelectField
            ariaLabel="Estado del checklist"
            className={control}
            value={filters.status}
            options={[
              { value: '', label: 'Todos los estados' },
              ...statuses.map(s => ({
                value: s,
                label: complianceStatuses[s],
              })),
            ]}
            onChange={result => change({ result, day: '' })}
          />
          {(filters.day || filters.code || filters.status || page > pages) && (
            <button
              type="button"
              className={control}
              onClick={() => change(clear)}>
              Ver todos
            </button>
          )}
        </div>
      </div>
      {!items.length ? (
        <p className="m-0 p-5 text-sm text-slate-500">
          Sin resultados en esta página.
        </p>
      ) : (
        <div className={results.list + ' overflow-x-auto'}>
          <table className={table}>
            <thead>
              <tr>
                <th>
                  {items.some(i => i.vrf) ? 'Activo o sistema' : 'Activo'}
                </th>
                <th>Checklist</th>
                <th>Vencimiento</th>
                <th>Estado</th>
                <th>Registro</th>
              </tr>
            </thead>
            <tbody>
              {items.map(item => {
                const targetHref = reportTargetHref(item, propertyId, returnTo);
                const href =
                  item.vrf?.response && item.submitted
                    ? systemReportHref(
                        propertyId,
                        item.vrf.num,
                        item.submitted,
                        item.vrf.response,
                      )
                    : item.response_id &&
                      propertyChecklistResponseHref(
                        propertyId,
                        item.response_id,
                        returnTo,
                      );
                return (
                  <tr
                    key={[item.asset_id, item.period_start, item.seq].join(
                      ':',
                    )}>
                    <td>
                      {targetHref ? (
                        <Link
                          className={
                            'whitespace-nowrap font-semibold text-slate-900 hover:text-emerald-800'
                          }
                          prefetch={false}
                          href={targetHref}>
                          {item.code || 'Ver activo'}
                        </Link>
                      ) : (
                        <b>{item.code}</b>
                      )}
                      <span className="block text-xs text-slate-500">
                        {item.specialty}
                      </span>
                    </td>
                    <td>
                      {categoryName(item.category || 'Activo')}
                      {item.component && ' · ' + componentLabel(item.component)}
                      <span className="block text-xs text-slate-500">
                        {frequencies[item.frequency]} ·{' '}
                        {dateLabel(item.period_start)}
                        {item.seq > 1 && ' · N.º ' + item.seq}
                      </span>
                    </td>
                    <td className="whitespace-nowrap tabular-nums">
                      <span aria-hidden className={results.dateLabel}>
                        Vencimiento
                      </span>
                      {dateLabel(item.deadline)} · {item.deadline.slice(11, 16)}
                    </td>
                    <td>
                      <span
                        className={
                          'inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ' +
                          colors[item.status]
                        }>
                        {complianceStatuses[item.status]}
                      </span>
                    </td>
                    <td>
                      <span aria-hidden className={results.dateLabel}>
                        Registro
                      </span>
                      {href && item.submitted ? (
                        <Link
                          className={
                            'inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap text-emerald-900 hover:bg-emerald-50'
                          }
                          prefetch={false}
                          href={href}
                          title="Ver respuesta">
                          <span className="sr-only">
                            Ver respuesta de {item.code || 'activo'} del{' '}
                          </span>
                          {dateLabel(item.submitted)} ·{' '}
                          {item.submitted.slice(11, 16)}
                          <ArrowUpRight size={14} aria-hidden />
                        </Link>
                      ) : item.submitted ? (
                        dateLabel(item.submitted) +
                        ' · ' +
                        item.submitted.slice(11, 16)
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {page <= pages && (
        <HistoryPager
          count={report.count}
          page={page - 1}
          size={REPORT_BATCH}
          label="checklists"
          go={i => change({ resultsPage: String(i + 1) })}
        />
      )}
    </section>
  );
}
