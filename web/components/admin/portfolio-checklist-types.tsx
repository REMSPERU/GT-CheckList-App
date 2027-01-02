'use client';

import { RequestStatus } from '@/components/ui/request-status';
import { useCallback, useId, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowUpRight, ChevronDown, X } from 'lucide-react';
import { useChecklistReport } from '@/hooks/use-checklist-report';
import { categoryName, componentLabel } from '@/lib/checklist-components';
import {
  done,
  total,
  groupChecklistPeriods,
  type ChecklistTypeGroup,
} from '@/lib/checklist-overview';
import {
  reportTargetHref,
  systemReportHref,
} from '@/lib/property-checklist-routes';
import { getSupabaseClient } from '@/lib/supabase-browser';
import {
  complianceStatuses,
  getChecklistCompliance,
  type Counts,
  type ComplianceFilters,
  type ComplianceReport,
  type PortfolioType,
} from '@/services/admin/checklist-compliance.service';
import { HistoryPager } from './history-controls';
import { FilterPicker } from './operation-subcategory-picker';
import { SearchBox, frequency } from './checklist-review';
import r from './property-responses.module.css';
import s from './portfolio-types.module.css';

const GROUP_SIZE = 10;
const PERIOD_SIZE = 7;
const ENTRY_SIZE = 6;
const fmt = new Intl.DateTimeFormat('es-PE', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
function date(value: string) {
  return (
    fmt.format(new Date(value.slice(0, 10))) +
    (value.length > 10 ? ' · ' + value.slice(11, 16) : '')
  );
}
function periodLabel(row: PortfolioType) {
  const start = new Date(row.period_start);
  const end = new Date(row.period_end);
  return row.period_start === row.period_end
    ? fmt.format(start)
    : fmt.formatRange(start, end);
}
const labels: Record<string, string> = {
  on_time: 'A tiempo',
  late: 'Fuera de plazo',
  pending: 'Pendientes',
  overdue: 'Vencidos',
};

interface Scope {
  filters: ComplianceFilters;
  returnTo: string;
}
interface Props extends Scope {
  report: ComplianceReport;
  page: number;
  change: (updates: Record<string, string>) => void;
}

export function PortfolioChecklistTypes({
  report,
  page,
  filters,
  change,
  returnTo,
}: Props) {
  const types = groupChecklistPeriods(report.types);
  const current = Math.min(
    page,
    Math.max(1, Math.ceil(types.length / GROUP_SIZE)),
  );
  const first = (current - 1) * GROUP_SIZE;
  const only = labels[filters.status] || (filters.day ? 'Realizados' : '');
  return (
    <section
      id="compliance-details"
      tabIndex={-1}
      aria-label="Detalle de checklists"
      className={s.detail}>
      <header className={s.tools}>
        <h2>
          Por tipo de checklist{' '}
          <small>
            {report.count.toLocaleString('es-PE')}{' '}
            {report.count === 1 ? 'registro' : 'registros'}
          </small>
        </h2>
        <div className={r.controls + ' ' + s.controls}>
          {filters.day && (
            <button
              className={s.day}
              onClick={() => change({ day: '' })}
              aria-label="Quitar filtro de día">
              {date(filters.day)} <X size={13} />
            </button>
          )}
          <SearchBox
            placeholder="Código del activo"
            value={filters.code}
            onChange={code => change({ code })}
          />
          <FilterPicker
            className={r.picker}
            value={filters.status}
            label="Estado del checklist"
            noun="estado"
            allLabel="Todos los estados"
            options={Object.entries(labels).map(([key, name]) => ({
              key,
              name,
            }))}
            onChange={result => change({ result, day: '' })}
          />
        </div>
      </header>
      <div className={s.sheet} data-single={!!only}>
        <div className={s.columns} aria-hidden>
          <span>Checklist</span>
          <span>Inmueble</span>
          <span>Período</span>
          {only ? (
            <span>{only}</span>
          ) : (
            <>
              <span>Realizados</span>
              <span>Pendientes</span>
              <span>Vencidos</span>
            </>
          )}
        </div>
        {!types.length && (
          <p className={s.notice}>No hay registros con estos filtros.</p>
        )}
        {types.slice(first, first + GROUP_SIZE).map(group => (
          <TypeRow
            key={JSON.stringify([filters, group.key])}
            group={group}
            filters={filters}
            returnTo={returnTo}
            only={only}
          />
        ))}
        <HistoryPager
          label="grupos"
          count={types.length}
          page={current - 1}
          size={GROUP_SIZE}
          go={index => change({ resultsPage: String(index + 1) })}
        />
      </div>
    </section>
  );
}

function TypeRow({
  group,
  filters,
  returnTo,
  only,
}: Scope & { group: ChecklistTypeGroup; only: string }) {
  const { periods, counts } = group;
  const row = periods[0];
  const single = periods.length === 1;
  const mixed = periods.some(p => p.frequency !== row.frequency);
  return (
    <Disclosure
      label={
        <>
          <span className={s.name}>
            <ChevronDown size={15} aria-hidden />
            <span>
              <strong>
                {categoryName(row.category || 'Activo')}
                {row.component && ' · ' + componentLabel(row.component)}
              </strong>
              <small>
                {!mixed && (frequency[row.frequency] ?? row.frequency) + ' · '}
                {row.specialty}
              </small>
            </span>
          </span>
          <span className={s.site}>{row.property_name}</span>
          {single ? (
            <span className={s.singlePeriod}>
              <span className={s.date}>{periodLabel(row)}</span>
              <span className={s.assets}>
                {row.assets}{' '}
                {row.is_vrf
                  ? row.assets === 1
                    ? 'sistema'
                    : 'sistemas'
                  : row.assets === 1
                    ? 'activo'
                    : 'activos'}
              </span>
            </span>
          ) : (
            <span className={s.periodCount}>{periods.length} períodos</span>
          )}
          <Metrics row={counts} only={only} status={filters.status} />
        </>
      }>
      {single ? (
        <Entries filters={filters} row={row} returnTo={returnTo} />
      ) : (
        <Periods
          periods={periods}
          mixed={mixed}
          only={only}
          filters={filters}
          returnTo={returnTo}
        />
      )}
    </Disclosure>
  );
}

function Periods({
  periods,
  mixed,
  only,
  filters,
  returnTo,
}: Scope & { periods: PortfolioType[]; mixed: boolean; only: string }) {
  const [page, setPage] = useState(0);
  const current = Math.min(page, Math.ceil(periods.length / PERIOD_SIZE) - 1);
  const first = current * PERIOD_SIZE;
  return (
    <>
      {periods.slice(first, first + PERIOD_SIZE).map(row => (
        <Disclosure
          nested
          key={row.frequency + row.period_start}
          label={
            <>
              <span className={s.name}>
                <ChevronDown size={14} aria-hidden />
                <span>
                  {periodLabel(row)}
                  {mixed && (
                    <small>{frequency[row.frequency] ?? row.frequency}</small>
                  )}
                </span>
              </span>
              <span className={s.assets}>
                {row.assets}{' '}
                {row.is_vrf
                  ? row.assets === 1
                    ? 'sistema'
                    : 'sistemas'
                  : row.assets === 1
                    ? 'activo'
                    : 'activos'}
              </span>
              <Metrics row={row} only={only} status={filters.status} />
            </>
          }>
          <Entries filters={filters} row={row} returnTo={returnTo} />
        </Disclosure>
      ))}
      <HistoryPager
        label="períodos"
        count={periods.length}
        page={current}
        size={PERIOD_SIZE}
        go={setPage}
      />
    </>
  );
}

function Metrics({
  row,
  only,
  status,
}: {
  row: Counts;
  only: string;
  status: string;
}) {
  return only ? (
    <span data-tone={status || 'on_time'}>
      <small>{only}</small>
      {total(row)}
    </span>
  ) : (
    <>
      <span data-tone={done(row) ? 'on_time' : ''}>
        <small>Realizados</small>
        {done(row)} <span className={s.planned}>de {total(row)}</span>
      </span>
      <span data-tone={row.pending ? 'pending' : ''}>
        <small>Pendientes</small>
        {row.pending}
      </span>
      <span data-tone={row.overdue ? 'overdue' : ''}>
        <small>Vencidos</small>
        {row.overdue}
      </span>
    </>
  );
}

function Disclosure({
  label,
  children,
  nested = false,
}: {
  label: ReactNode;
  children: ReactNode;
  nested?: boolean;
}) {
  const [phase, setPhase] = useState<'open' | 'closing' | 'closed'>('closed');
  const open = phase === 'open';
  function toggle() {
    if (!open) setPhase('open');
    else
      setPhase(
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'closed'
          : 'closing',
      );
  }
  const panel = useId();
  return (
    <div className={nested ? s.periodRow : s.row}>
      <button
        type="button"
        className={s.columns}
        aria-controls={panel}
        aria-expanded={open}
        onClick={toggle}>
        {label}
      </button>
      <div
        id={panel}
        className={s.panel}
        inert={!open}
        aria-hidden={!open}
        onTransitionEnd={e => {
          if (e.target === e.currentTarget && phase === 'closing')
            setPhase('closed');
        }}>
        <div>{phase !== 'closed' && children}</div>
      </div>
    </div>
  );
}

function Entries({ row, filters, returnTo }: Scope & { row: PortfolioType }) {
  const [page, setPage] = useState(0);
  const load = useCallback(
    (signal: AbortSignal) =>
      getChecklistCompliance(
        getSupabaseClient(),
        { ...filters, page: page + 1 },
        signal,
        false,
        row,
      ),
    [filters, row, page],
  );
  const { state, previousReport, refresh } = useChecklistReport(load, false);
  const report = state?.report ?? previousReport;
  if (state?.error)
    return (
      <p role="alert" className={s.notice}>
        No se pudo cargar el detalle.{' '}
        <button onClick={refresh}>Reintentar</button>
      </p>
    );
  if (!report)
    return (
      <p
        role="status"
        className={s.loading}
        style={{
          height:
            64 +
            Math.min(total(row), ENTRY_SIZE) * 38 +
            (total(row) > ENTRY_SIZE ? 60 : 0),
        }}>
        <RequestStatus>Cargando registros…</RequestStatus>
      </p>
    );
  return (
    <div className={s.entries} aria-busy={!state} inert={!state}>
      <div className={s.entry}>
        <span>{row.is_vrf ? 'Sistema' : 'Activo'}</span>
        <span>Vencimiento</span>
        <span>Estado</span>
        <span>Registro</span>
      </div>
      {report.items.map(item => {
        const target = reportTargetHref(item, item.property_id, returnTo);
        return (
          <div
            className={s.entry}
            data-recorded={!!item.submitted}
            key={JSON.stringify([item.asset_id, item.period_start, item.seq])}>
            {target ? (
              <Link prefetch={false} href={target}>
                {item.code || 'Ver activo'}
                <ArrowUpRight aria-hidden size={12} />
              </Link>
            ) : (
              <b>{item.code}</b>
            )}
            <span>
              <small>Vencimiento </small>
              {date(item.deadline)}
              {item.seq > 1 && ' · N.º ' + item.seq}
            </span>
            <span className={s.status} data-tone={item.status}>
              {complianceStatuses[item.status]}
            </span>
            {item.submitted && item.response_id ? (
              <Link
                prefetch={false}
                href={
                  item.vrf?.response
                    ? systemReportHref(
                        item.property_id,
                        item.vrf.num,
                        item.submitted,
                        item.vrf.response,
                      )
                    : '/admin/checklist/' +
                      item.response_id +
                      '?returnTo=' +
                      encodeURIComponent(returnTo)
                }
                title="Ver respuesta">
                <small>Registro </small>
                {date(item.submitted)}
                <ArrowUpRight size={13} aria-hidden />
              </Link>
            ) : (
              <span>
                {item.submitted ? (
                  <>
                    <small>Registro </small>
                    {date(item.submitted)}
                  </>
                ) : (
                  '—'
                )}
              </span>
            )}
          </div>
        );
      })}
      {!report.items.length && (
        <p className={s.notice}>
          Sin registros.{' '}
          <button onClick={() => setPage(0)}>Volver al inicio</button>
        </p>
      )}
      <HistoryPager
        label="registros"
        count={report.count}
        page={page}
        size={ENTRY_SIZE}
        go={setPage}
      />
    </div>
  );
}
