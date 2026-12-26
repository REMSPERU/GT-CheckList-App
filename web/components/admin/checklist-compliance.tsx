'use client';

import { useEffect, useMemo, useRef, useCallback } from 'react';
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
  ChevronLeft,
  ChevronRight,
  RotateCw,
  Search,
} from 'lucide-react';

import { AdminPagination } from '@/components/admin/admin-pagination';
import { SelectField } from '@/components/ui/select-field';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { categoryName, componentLabel } from '@/lib/checklist-components';
import {
  propertyChecklistResponseHref,
  reportAssetHref,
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

function endsOn(start: string) {
  if (start.endsWith('01')) return shift(start, 14);
  const end = new Date(start + 'T00:00:00Z');
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return end.toISOString().slice(0, 10);
}

function count(row: Counts) {
  return row.on_time + row.late + row.pending + row.overdue;
}

function progress(row: Counts) {
  return count(row)
    ? Math.round(((row.on_time + row.late) * 1000) / count(row)) / 10 + '%'
    : '—';
}

type Change = (updates: Record<string, string>) => void;

export default function ChecklistCompliance({
  propertyId,
}: {
  propertyId?: string;
}) {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const query = params.toString();
  const today = useLimaDay();
  const period = useMemo(
    () => readPeriod(new URLSearchParams(query), today),
    [query, today],
  );
  const filters = useMemo(() => {
    const search = new URLSearchParams(query);
    const param = (key: string) => search.get(key) ?? '';
    const cutoff = param('cutoff');
    const to = propertyId
      ? period.to
      : isDate(cutoff) && cutoff <= today && cutoff >= '2000-01-01'
        ? cutoff
        : today;
    const from = propertyId
      ? period.from
      : param('range') === 'day'
        ? to
        : startOfFortnight(to);
    const rawDay = param('day');
    const day = isDate(rawDay) && rawDay >= from && rawDay <= to ? rawDay : '';
    const result = param('result');
    const status = Object.hasOwn(complianceStatuses, result) ? result : '';
    const id = (value: string) =>
      /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value) ? value : '';
    const page = Number(param('resultsPage'));
    return {
      from,
      to,
      property: propertyId || id(param('site')),
      system: id(param('system')),
      status,
      frequency: Object.hasOwn(frequencies, param('frequency'))
        ? param('frequency')
        : '',
      day,
      code: param('code').trim().slice(0, 80),
      page: Number.isInteger(page) && page >= 1 && page <= 1000000 ? page : 1,
    };
  }, [query, propertyId, today, period]);
  const request = useCallback(
    (signal: AbortSignal) =>
      getChecklistCompliance(
        getSupabaseClient(),
        filters,
        signal,
        !!propertyId,
      ),
    [filters, propertyId],
  );
  const { state, refresh } = useChecklistReport(
    request,
    propertyId && filters.to === today ? true : 'global',
  );
  const report = state?.report;
  const focusDetails = useRef(false);
  useEffect(() => {
    if (report && focusDetails.current) {
      focusDetails.current = false;
      document.getElementById('compliance-details')?.focus();
    }
  }, [report]);
  const single = propertyId
    ? period.to === period.from
    : params.get('range') === 'day';
  const change: Change = updates => {
    if (updates.day || updates.result || updates.resultsPage || updates.code) {
      focusDetails.current = true;
    }
    const next = new URLSearchParams(query);
    next.delete('resultsPage');
    for (const [key, value] of Object.entries(updates)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    router.replace(pathname + '?' + next.toString(), { scroll: false });
  };
  const reset = { result: '', day: '', code: '' };
  const setDate = (value: string) => {
    if (isDate(value) && value >= '2000-01-01')
      change({ ...reset, cutoff: value >= today ? '' : value });
  };
  const previous = shift(filters.from, -1);
  const next = single
    ? shift(filters.to, 1)
    : endsOn(shift(endsOn(filters.from), 1));
  const totals = report?.groups.reduce(
    (sum, g) => {
      for (const key of statuses) sum[key] += g[key];
      return sum;
    },
    { on_time: 0, late: 0, pending: 0, overdue: 0 },
  );
  const returnTo = query ? pathname + '?' + query : pathname;
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      {!propertyId && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="m-0 text-xl font-bold text-slate-900">
              Cumplimiento de checklists
            </h2>
            <button
              type="button"
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-50"
              disabled={!state}
              onClick={refresh}>
              <RotateCw size={14} aria-hidden />
              {state?.time ? 'Actualizar · ' + state.time : 'Actualizar'}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg bg-slate-100 p-1">
              {['Quincena', 'Día'].map((label, index) => (
                <button
                  type="button"
                  key={label}
                  aria-pressed={single === !!index}
                  onClick={() =>
                    change({ ...reset, range: index ? 'day' : '' })
                  }
                  className="rounded-md px-4 py-2 text-sm font-bold text-slate-600 aria-pressed:bg-white aria-pressed:text-emerald-950 aria-pressed:shadow-sm">
                  {label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <button
                className={control}
                type="button"
                aria-label="Periodo anterior"
                disabled={previous < '2000-01-01'}
                onClick={() => setDate(previous)}>
                <ChevronLeft size={16} />
              </button>
              <input
                type="date"
                className={control}
                aria-label="Fecha de corte"
                min="2000-01-01"
                max={today}
                value={filters.to}
                onChange={event => setDate(event.target.value)}
              />
              <button
                className={control}
                type="button"
                aria-label="Periodo siguiente"
                disabled={filters.to === today}
                onClick={() => setDate(next)}>
                <ChevronRight size={16} />
              </button>
            </div>
            {filters.to !== today && (
              <button
                className={control}
                onClick={() => setDate(today)}
                type="button">
                Hoy
              </button>
            )}
            <span className="text-sm font-semibold text-slate-600">
              {single
                ? dateLabel(filters.to)
                : dateLabel(filters.from) + ' – ' + dateLabel(filters.to)}
            </span>
          </div>
        </>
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
          Cargando cumplimiento…
        </p>
      ) : (
        <>
          <div
            className={
              'grid min-w-0 gap-2 ' +
              (propertyId ? 'md:grid-cols-2' : 'md:grid-cols-3')
            }>
            {!propertyId && (
              <SelectField
                ariaLabel="Inmueble"
                value={filters.property}
                options={[
                  { value: '', label: 'Todos los inmuebles' },
                  ...report.properties,
                ]}
                onChange={site => change({ ...reset, site, system: '' })}
              />
            )}
            <SelectField
              ariaLabel={propertyId ? 'Categoría' : 'Especialidad'}
              value={filters.system}
              options={[
                {
                  value: '',
                  label: propertyId
                    ? 'Todas las categorías'
                    : 'Todas las especialidades',
                },
                ...report.systems,
              ]}
              onChange={system => change({ ...reset, system })}
            />
            <SelectField
              ariaLabel="Frecuencia"
              value={filters.frequency}
              options={[
                { value: '', label: 'Todas las frecuencias' },
                ...Object.entries(frequencies).map(([value, label]) => ({
                  value,
                  label,
                })),
              ]}
              onChange={frequency => change({ ...reset, frequency })}
            />
          </div>
          {!count(totals) ? (
            <div className={card + ' p-6 text-sm text-slate-600'}>
              No hay checklists programados para esta selección.{' '}
              <button
                className="font-bold text-emerald-800"
                onClick={() =>
                  change({ ...reset, site: '', system: '', frequency: '' })
                }>
                Limpiar filtros
              </button>
            </div>
          ) : (
            <>
              {!propertyId && (
                <>
                  <section
                    className={
                      card +
                      ' grid grid-cols-2 gap-px bg-slate-100 lg:grid-cols-6'
                    }
                    aria-label="Resumen del periodo">
                    <div className="col-span-2 flex items-center justify-between gap-2 bg-emerald-950 px-5 py-4 text-white">
                      <div>
                        <strong className="block text-2xl tabular-nums">
                          {progress(totals)}
                        </strong>
                        <span className="text-xs text-emerald-100">
                          {totals.on_time + totals.late} de {count(totals)}{' '}
                          realizados
                        </span>
                      </div>
                      <span className="text-sm font-semibold">Avance</span>
                    </div>
                    {statuses.map(status => (
                      <button
                        key={status}
                        type="button"
                        aria-pressed={filters.status === status}
                        onClick={() =>
                          change({
                            ...reset,
                            result: filters.status === status ? '' : status,
                          })
                        }
                        className={
                          colors[status] +
                          ' grid gap-1 px-4 py-3 text-left hover:brightness-95 aria-pressed:shadow-[inset_0_-3px_currentColor]'
                        }>
                        <span className="text-xs font-bold">
                          {complianceStatuses[status]}
                        </span>
                        <strong className="text-xl tabular-nums">
                          {totals[status]}
                        </strong>
                      </button>
                    ))}
                  </section>
                  {!single && (
                    <DailyChart
                      report={report}
                      filters={filters}
                      change={change}
                      completed={totals.on_time + totals.late}
                    />
                  )}
                  <Breakdown groups={report.groups} change={change} />
                </>
              )}
              <Results
                report={report}
                filters={filters}
                change={change}
                propertyId={propertyId}
                returnTo={returnTo}
              />
              {!propertyId && (
                <p className="m-0 text-xs text-slate-500">
                  Según el inventario y las programaciones vigentes. Cada
                  subcomponente programado cuenta como un checklist.
                </p>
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
    <section className={card + ' p-4'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-base font-bold text-slate-900">
          Activos revisados por día
        </h3>
        {prior > 0 && (
          <span className="text-xs text-slate-500">
            Ya realizados al inicio del periodo · {prior} checklists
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
            className="flex min-w-10 flex-1 flex-col items-center gap-1 rounded-lg pt-1 pb-2 text-xs text-slate-700 tabular-nums enabled:hover:bg-emerald-50 aria-pressed:bg-emerald-100"
            title={
              dateLabel(d.day) +
              ' · ' +
              d.assets +
              ' equipos · ' +
              d.completed +
              ' checklists'
            }
            aria-label={
              dateLabel(d.day) +
              ', ' +
              d.assets +
              ' equipos, ' +
              d.completed +
              ' checklists'
            }>
            <span className="flex h-24 w-full flex-col items-center justify-end gap-1 border-b border-slate-200">
              <strong>{d.assets}</strong>
              <span
                style={{
                  height: d.assets ? Math.max(3, (72 * d.assets) / max) : 0,
                }}
                className="w-3/5 max-w-9 rounded-t bg-teal-600"
              />
            </span>
            {d.day.slice(8)}
          </button>
        ))}
      </div>
    </section>
  );
}

function Breakdown({ groups, change }: { groups: Group[]; change: Change }) {
  return (
    <section className={card}>
      <h3 className="m-0 px-4 py-3 text-base font-bold text-slate-900">
        Por inmueble y especialidad
      </h3>
      <div className="max-h-80 overflow-auto">
        <table className={table + ' tabular-nums'}>
          <thead className="sticky top-0">
            <tr>
              <th>Inmueble</th>
              <th>Especialidad</th>
              <th>Avance</th>
              <th>Realizados</th>
              {statuses.map(s => (
                <th key={s}>{complianceStatuses[s]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map(g => (
              <tr key={g.property_id + g.system_id}>
                <td className="font-semibold">{g.property_name}</td>
                <td>
                  <button
                    type="button"
                    className="text-left font-bold text-emerald-800 hover:underline"
                    onClick={() =>
                      change({
                        site: g.property_id,
                        system: g.system_id,
                        day: '',
                        result: '',
                        code: '',
                      })
                    }>
                    {g.specialty}
                  </button>
                </td>
                <td className="font-bold text-emerald-900">{progress(g)}</td>
                <td>
                  {g.on_time + g.late} / {count(g)}
                </td>
                {statuses.map(s => (
                  <td
                    key={s}
                    className={
                      s === 'overdue' && g[s] ? 'font-bold text-rose-800' : ''
                    }>
                    {g[s]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Results({
  report,
  filters,
  propertyId,
  returnTo,
  change,
}: {
  report: ComplianceReport;
  filters: ComplianceFilters;
  propertyId?: string;
  returnTo: string;
  change: Change;
}) {
  const pages = Math.max(1, Math.ceil(report.count / 20));
  const clear = { day: '', code: '', result: '' };
  return (
    <section
      id="compliance-details"
      tabIndex={-1}
      aria-label="Detalle de checklists"
      className={
        card +
        ' scroll-mt-20 focus-visible:outline-emerald-800' +
        (propertyId ? ' ' + results.property : '')
      }>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <h3 className="m-0 text-base font-bold text-slate-900">
          {propertyId ? 'Checklists' : 'Detalle'} ·{' '}
          {report.count.toLocaleString('es-PE')}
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
              aria-label="Código del activo"
              placeholder="Código del activo"
              className="min-h-10 min-w-0 px-3 text-sm"
              maxLength={80}
              defaultValue={filters.code}
            />
            <button
              type="submit"
              aria-label="Buscar activo"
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
          {(filters.day ||
            filters.code ||
            filters.status ||
            filters.page > pages) && (
            <button
              type="button"
              className={control}
              onClick={() => change(clear)}>
              Ver todos
            </button>
          )}
        </div>
      </div>
      {!report.items.length ? (
        <p className="m-0 p-5 text-sm text-slate-500">
          Sin resultados en esta página.
        </p>
      ) : (
        <div
          className={
            propertyId ? results.list + ' overflow-x-auto' : 'overflow-x-auto'
          }>
          <table className={table}>
            <thead>
              <tr>
                <th>Activo</th>
                <th>Checklist</th>
                <th>Vencimiento</th>
                <th>Estado</th>
                <th>Registro</th>
              </tr>
            </thead>
            <tbody>
              {report.items.map(item => {
                const href =
                  item.response_id &&
                  (propertyId
                    ? propertyChecklistResponseHref(
                        propertyId,
                        item.response_id,
                        returnTo,
                      )
                    : '/admin/checklist/' +
                      item.response_id +
                      '?returnTo=' +
                      encodeURIComponent(returnTo));
                return (
                  <tr
                    key={[item.asset_id, item.period_start, item.seq].join(
                      ':',
                    )}>
                    <td>
                      <Link
                        className={
                          propertyId
                            ? 'whitespace-nowrap font-semibold text-slate-900 hover:text-emerald-800'
                            : 'whitespace-nowrap font-bold text-emerald-800 hover:underline'
                        }
                        prefetch={false}
                        href={reportAssetHref(item.root_id, returnTo)}>
                        {item.code || 'Ver activo'}
                      </Link>
                      <span className="block text-xs text-slate-500">
                        {propertyId ? item.specialty : item.property_name}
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
                      {propertyId && (
                        <span aria-hidden className={results.dateLabel}>
                          Vencimiento
                        </span>
                      )}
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
                      {propertyId && (
                        <span aria-hidden className={results.dateLabel}>
                          Registro
                        </span>
                      )}
                      {href && item.submitted ? (
                        <Link
                          className={
                            propertyId
                              ? 'inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap text-emerald-900 hover:bg-emerald-50'
                              : 'inline-flex items-center gap-1 whitespace-nowrap font-semibold text-emerald-800 hover:underline'
                          }
                          prefetch={false}
                          href={href}
                          title="Ver respuesta">
                          {propertyId && (
                            <span className="sr-only">
                              Ver respuesta de {item.code || 'activo'} del{' '}
                            </span>
                          )}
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
      {(pages > 1 || filters.page > 1) && (
        <AdminPagination
          page={filters.page}
          totalPages={pages}
          isLoading={false}
          setPage={n => change({ resultsPage: String(n) })}
        />
      )}
    </section>
  );
}
