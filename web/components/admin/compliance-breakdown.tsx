'use client';

import {
  statuses,
  groupByProperty,
} from '@/modules/checklists/domain/compliance';

import { useId, useState } from 'react';
import styles from './checklist-portfolio.module.css';
import Link from 'next/link';
import { shiftDay as shift } from '@/lib/checklist-period';
import { ArrowUpRight, ChevronDown, ChevronRight, Search } from 'lucide-react';

import { HistoryPager } from './history-controls';
import { CountColumns } from './checklist-summary';
import {
  done,
  total as count,
  checklistCompletion,
} from '@/lib/checklist-overview';
import { percent } from './property-metrics';
import { SelectField } from '@/components/ui/select-field';
import { categoryName, componentLabel } from '@/lib/checklist-components';
import {
  propertyChecklistResponseHref,
  reportTargetHref,
  systemReportHref,
} from '@/lib/property-checklist-routes';
import {
  complianceStatuses,
  type ComplianceReport,
  type Counts,
  type Group,
  type ComplianceFilters,
} from '@/services/admin/checklist-compliance.service';
import results from './checklist-compliance-results.module.css';

import {
  REPORT_BATCH,
  card,
  control,
  table,
  frequencies,
  colors,
  dateLabel,
  type Change,
} from './compliance-display';
export function DailyChart({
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

export function Breakdown({
  groups,
  change,
}: {
  groups: Group[];
  change: Change;
}) {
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

export function Results({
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
