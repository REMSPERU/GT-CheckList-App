'use client';
import { RequestStatus } from '@/components/ui/request-status';
import { useCallback, useState } from 'react';
import { ChevronDown, History } from 'lucide-react';
import { useChecklistReport, useLimaDay } from '@/hooks/use-checklist-report';
import {
  shiftDay,
  earliestChecklistDate,
  validDay,
} from '@/lib/checklist-period';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { total, done, checklistCompletion } from '@/lib/checklist-overview';
import type { Counts } from '@/services/admin/checklist-compliance.service';
import { propertyChecklistHref } from '@/lib/property-checklist-routes';
import { formatDate } from '@/utils/date';
import { OperationTrend } from './operation-trend';
import { RangeChange, HistoryPager } from './history-controls';
import ChecklistRecalculations from './checklist-recalculations';
import { percent } from './property-metrics';
import { ReportPeriodControls } from './report-period-controls';
import h from './operation-history.module.css';
import s from './checklist-portfolio.module.css';

type RecordRow = Counts & {
  day: string;
  name: string;
  id: string;
  revision: number;
  recalculations: number;
  has_activity: boolean;
  working_day: boolean;
};
interface Day extends Counts {
  day: string;
  sites: RecordRow[];
  changes: number;
}
function byDate(rows: RecordRow[]) {
  const days = new Map<string, Day>();
  for (const row of rows) {
    const group: Day = days.get(row.day) ?? {
      day: row.day,
      sites: [],
      changes: 0,
      on_time: 0,
      late: 0,
      pending: 0,
      overdue: 0,
    };
    group.sites.push(row);
    group.changes += row.recalculations;
    group.on_time += row.on_time;
    group.late += row.late;
    group.pending += row.pending;
    group.overdue += row.overdue;
    days.set(row.day, group);
  }
  return [...days.values()];
}
export function PortfolioHistory({
  auditors,
  technicians,
  params,
  change,
}: {
  auditors: string[];
  technicians: string[];
  params: URLSearchParams;
  change: (values: Record<string, string>) => void;
}) {
  const yesterday = shiftDay(useLimaDay(), -1);
  const end = params.get('hasta') || '';
  const start = params.get('desde') || '';
  const to = validDay(end) && end <= yesterday ? end : yesterday;
  const from =
    validDay(start) && start <= to && start >= shiftDay(to, -365)
      ? start
      : shiftDay(to, -29);
  const selected = params.get('fila') ?? '';
  const [audit, setAudit] = useState('');
  const request = useCallback(
    async (signal: AbortSignal) => {
      const { data, error } = await getSupabaseClient()
        .rpc('checklist_portfolio_history', {
          p_from: from,
          p_to: to,
          p_site: null,
          ...(technicians.length && { p_technicians: technicians }),
          ...(auditors.length && { p_auditors: auditors }),
        })
        .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(30000)]));
      if (error || !Array.isArray(data))
        throw error ?? new Error('Cierres no disponibles');
      return byDate(data);
    },
    [from, to, auditors, technicians],
  );
  const { state, refresh } = useChecklistReport(request, 'global');
  const days = state?.report ?? [];
  const points = days
    .filter(
      d => total(d) > 0 && d.sites.some(a => a.working_day || a.has_activity),
    )
    .map(d => ({ day: d.day, percent: checklistCompletion(d) }))
    .reverse();
  const offset = days.findIndex(d => d.day === selected);
  const requested = Number(params.get('pagina'));
  const page =
    offset >= 0
      ? Math.floor(offset / 10)
      : Number.isInteger(requested) &&
          requested > 0 &&
          requested <= Math.ceil(days.length / 10)
        ? requested - 1
        : 0;
  function open(day: string) {
    change({
      fila: day === selected ? '' : day,
      pagina: String(
        (day === selected
          ? page
          : Math.floor(days.findIndex(d => d.day === day) / 10)) + 1,
      ),
    });
    setAudit('');
  }
  function range(desde: string, hasta: string) {
    change({ desde, hasta, fila: '', pagina: '' });
  }
  return (
    <section className={h.history} aria-label="Historial de cumplimiento">
      <ReportPeriodControls
        from={from}
        to={to}
        max={yesterday}
        min={earliestChecklistDate}
        maxDays={366}
        onRange={range}
        shortcutsLabel="Cierres recientes"
        shortcuts={[7, 15, 30, 90, 365].map(n => (
          <button
            key={n}
            type="button"
            aria-pressed={to === yesterday && from === shiftDay(to, 1 - n)}
            onClick={() => range(shiftDay(yesterday, 1 - n), yesterday)}>
            {n === 365 ? '1 año' : n + ' días'}
          </button>
        ))}
      />
      {state?.error ? (
        <button onClick={refresh}>Reintentar carga de cierres</button>
      ) : !state ? (
        <RequestStatus centered>Cargando cierres…</RequestStatus>
      ) : !days.length ? (
        <p className={h.empty}>No hay cierres en este período.</p>
      ) : (
        <>
          {!!points.length && (
            <div className={h.plot}>
              <div className={h.title}>
                <h2>Cumplimiento por cierre</h2>
                <RangeChange
                  first={points[0]}
                  last={points[points.length - 1]}
                />
              </div>
              <OperationTrend days={points} onSelect={open} />
            </div>
          )}
          <div className={s.sheet}>
            <div className={s.scroll}>
              <div className={s.history}>
                <div className={s.columns}>
                  <span>Fecha de cierre</span>
                  <span>Inmuebles</span>
                  <span>Realizados</span>
                  <span>Vencidos</span>
                  <span>Cumplimiento</span>
                </div>
                {days.slice(page * 10, page * 10 + 10).map(d => (
                  <div key={d.day}>
                    <button
                      className={s.columns}
                      aria-expanded={selected === d.day}
                      onClick={() => open(d.day)}>
                      <span>
                        <ChevronDown size={15} />
                        {formatDate(d.day)}
                        {d.changes > 0 && (
                          <em>
                            <History size={14} />
                            {d.changes}{' '}
                            {d.changes === 1 ? 'recálculo' : 'recálculos'}
                          </em>
                        )}
                      </span>
                      <span>{d.sites.length}</span>
                      <span>
                        {done(d)} de {total(d)}
                      </span>
                      <span>{d.overdue}</span>
                      <strong>
                        {total(d) ? percent(checklistCompletion(d)) : '—'}
                      </strong>
                    </button>
                    {selected === d.day &&
                      d.sites.map(site => (
                        <div className={s.site} key={site.id}>
                          <div className={s.columns}>
                            <span>{site.name}</span>
                            <span>
                              {site.recalculations > 0 && (
                                <button
                                  className={s.audit}
                                  aria-expanded={audit === site.id}
                                  onClick={() =>
                                    setAudit(audit === site.id ? '' : site.id)
                                  }>
                                  {site.recalculations}{' '}
                                  {site.recalculations === 1
                                    ? 'recálculo'
                                    : 'recálculos'}{' '}
                                  <ChevronDown size={14} />
                                </button>
                              )}
                            </span>
                            <span>
                              {done(site)} de {total(site)}
                            </span>
                            <span>{site.overdue}</span>
                            <button
                              title="Ver detalle del inmueble"
                              onClick={() =>
                                change({
                                  historial: '',
                                  range: 'day',
                                  cutoff: d.day,
                                  from: '',
                                  site: site.id,
                                  system: '',
                                  frequency: '',
                                  result: '',
                                  code: '',
                                  day: '',
                                  regreso: d.day,
                                })
                              }>
                              {total(site)
                                ? percent(checklistCompletion(site))
                                : '—'}{' '}
                              ›
                            </button>
                          </div>
                          {site.recalculations > 0 && audit === site.id && (
                            <ChecklistRecalculations
                              inline
                              propertyId={site.id}
                              day={d.day}
                              returnTo={propertyChecklistHref(
                                site.id,
                                'cierres',
                                { fila: d.day, desde: from, hasta: to },
                              )}
                            />
                          )}
                        </div>
                      ))}
                  </div>
                ))}
              </div>
            </div>
            <HistoryPager
              count={days.length}
              page={page}
              size={10}
              go={i => change({ pagina: String(i + 1), fila: '' })}
            />
          </div>
        </>
      )}
    </section>
  );
}
