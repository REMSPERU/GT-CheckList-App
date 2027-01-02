'use client';

import { LoadingPanel, RequestStatus } from '@/components/ui/request-status';
import { ChecklistScope, useChecklistScope } from './checklist-scope';
import { useCallback, useEffect, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ChevronDown, ChevronRight, FileCheck2, History } from 'lucide-react';
import { useChecklistReport, useLimaDay } from '@/hooks/use-checklist-report';
import { checklistCompletion, done, total } from '@/lib/checklist-overview';
import {
  earliestChecklistDate,
  shiftDay,
  validDay,
} from '@/lib/checklist-period';
import { propertyChecklistHref } from '@/lib/property-checklist-routes';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { getPropertyChecklistHistory } from '@/services/admin/checklist-compliance.service';
import { formatDate } from '@/utils/date';
import { HistoryPager, RangeChange } from './history-controls';
import ChecklistRecalculations from './checklist-recalculations';
import { changeCount } from './operation-history';
import { OperationTrend } from './operation-trend';
import { percent } from './property-metrics';
import { ReportPeriodControls } from './report-period-controls';
import history from './operation-history.module.css';
import s from './checklist-history.module.css';

const weekday = new Intl.DateTimeFormat('es-PE', {
  weekday: 'long',
  timeZone: 'UTC',
});
const size = 10;
const number = (v: number) => v.toLocaleString('es-PE');

function useDays(id: string, from: string, to: string) {
  const { specialty, assetType } = useChecklistScope();
  const request = useCallback(
    (signal: AbortSignal) =>
      getPropertyChecklistHistory(
        getSupabaseClient(),
        id,
        from,
        to,
        signal,
        specialty,
        assetType,
      ),
    [id, from, to, specialty, assetType],
  );
  return useChecklistReport(request, 'global');
}

export default function ChecklistHistory({
  propertyId,
}: {
  propertyId: string;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const yesterday = shiftDay(useLimaDay(), -1);
  const start = params.get('desde') ?? '';
  const end = params.get('hasta') ?? '';
  const to = validDay(end) && end <= yesterday ? end : yesterday;
  const defaultStart = shiftDay(to, -29);
  const from =
    validDay(start) && start <= to && start >= shiftDay(to, -365)
      ? start
      : defaultStart < earliestChecklistDate
        ? earliestChecklistDate
        : defaultStart;
  const { query } = useChecklistScope();
  const { state, refresh, previousReport } = useDays(propertyId, from, to);
  const report = state?.report ?? previousReport;
  const days = report?.days;
  const selected = params.get('fila');
  const position = days?.findIndex(d => d.day === selected) ?? -1;
  const requested = Number(params.get('pagCierres'));
  const page =
    position >= 0
      ? Math.floor(position / size)
      : Number.isInteger(requested) &&
          requested > 0 &&
          requested <= Math.ceil((days?.length ?? 0) / size)
        ? requested - 1
        : 0;
  const table = useRef<HTMLDivElement>(null);
  const focus = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (
      position >= 0 &&
      focus.current &&
      !document.activeElement?.closest('[role=combobox]')
    ) {
      focus.current.focus({ preventScroll: true });
      focus.current.scrollIntoView({ block: 'center' });
    }
  }, [position, selected]);

  function go(index: number, expand?: string) {
    router.replace(
      propertyChecklistHref(propertyId, 'cierres', {
        ...query,
        desde: from,
        hasta: to,
        pagCierres: String(index + 1),
        ...(expand ? { fila: expand } : {}),
      }),
      { scroll: false },
    );
    if (index !== page) {
      table.current?.focus({ preventScroll: true });
      table.current?.scrollIntoView({ block: 'start' });
    }
  }
  function open(day?: string) {
    const target = propertyChecklistHref(propertyId, 'resumen', {
      ...query,
      desde: from,
      hasta: to,
      ...(day
        ? { range: 'day', cutoff: day, fila: day }
        : { range: 'custom', from, cutoff: to, pagCierres: String(page + 1) }),
    });
    router.push(target, { scroll: false });
    window.scrollTo(0, 0);
  }
  // A multi-day checklist can occur in several daily readings. Never add them up.
  const points = (days ?? [])
    .filter(d => d.working_day !== false || d.has_activity !== false)
    .map(d => ({ day: d.day, percent: checklistCompletion(d) }))
    .reverse();
  return (
    <section
      aria-busy={!state}
      className={history.history}
      aria-label="Historial de cumplimiento">
      <ReportPeriodControls
        from={from}
        to={to}
        min={earliestChecklistDate}
        max={yesterday}
        maxDays={366}
        onRange={(desde, hasta) =>
          router.replace(
            propertyChecklistHref(propertyId, 'cierres', {
              ...query,
              desde,
              hasta,
            }),
            { scroll: false },
          )
        }
        action={editing =>
          from !== to &&
          !!days?.length && (
            <button
              type="button"
              className={s.periodButton}
              disabled={editing || !state}
              onClick={() => open()}>
              Resumen del período <ChevronRight size={15} aria-hidden />
            </button>
          )
        }
      />
      {report ? (
        <ChecklistScope catalog={report.catalog} />
      ) : (
        <div className={s.scope} aria-hidden="true">
          <span className={s.pendingField} />
          <span className={s.pendingField} />
        </div>
      )}
      {!state && previousReport && (
        <div className={s.updating}>
          <RequestStatus>Actualizando cierres…</RequestStatus>
        </div>
      )}
      {state?.error ? (
        <div className={history.empty} role="alert">
          No se pudo cargar el historial.{' '}
          <button type="button" onClick={refresh}>
            Reintentar
          </button>
        </div>
      ) : !days ? (
        <LoadingPanel variant="chart">Cargando cierres…</LoadingPanel>
      ) : !days.length ? (
        <p className={history.empty} role="status">
          {Object.keys(query).length
            ? 'Sin cierres para estos filtros en el período seleccionado.'
            : 'No hay cierres en este período.'}
        </p>
      ) : (
        <div className={s.results} inert={!state}>
          <section className={history.plot}>
            <div className={history.title}>
              <div>
                <h2>Cumplimiento por cierre</h2>
                {!!points.length && (
                  <p>
                    {points.length === 1
                      ? '1 cierre'
                      : points.length + ' cierres'}
                    {points.length < days.length && ' en la gráfica'}
                  </p>
                )}
              </div>
              {!!points.length && (
                <RangeChange
                  first={points[0]}
                  last={points[points.length - 1]}
                />
              )}
            </div>
            {points.length ? (
              <OperationTrend days={points} onSelect={open} />
            ) : (
              <p className={history.empty}>
                Solo hay cierres de días no laborables sin actividad.
              </p>
            )}
          </section>
          <div
            ref={table}
            className={history.table + ' ' + s.days}
            role="region"
            aria-label="Cierres diarios"
            tabIndex={-1}>
            <div className={s.labels} aria-hidden>
              <span>Fecha de cierre</span>
              <span>Realizados</span>
              <span>Pendientes</span>
              <span>Vencidos</span>
              <span>Cumplimiento</span>
              <span>Estado</span>
            </div>
            {days.slice(page * size, (page + 1) * size).map(d => {
              const date = formatDate(d.day);
              const score = percent(checklistCompletion(d));
              const completed = number(done(d)) + ' de ' + number(total(d));
              const changed = d.revision > 1;
              const expanded = changed && selected === d.day;
              return (
                <div
                  key={d.day}
                  className={s.entry}
                  data-selected={selected === d.day}>
                  <button
                    type="button"
                    className={s.day}
                    ref={d.day === selected && !changed ? focus : undefined}
                    aria-label={
                      'Ver cierre del ' +
                      date +
                      ', ' +
                      score +
                      ', ' +
                      completed +
                      ' realizados, ' +
                      d.pending +
                      ' pendientes, ' +
                      d.overdue +
                      ' vencidos' +
                      (changed ? '' : ', original')
                    }
                    onClick={() => open(d.day)}>
                    <span>
                      <time dateTime={d.day}>{date}</time>
                      <small>{weekday.format(Date.parse(d.day))}</small>
                    </span>
                    <span>
                      {completed}
                      <small> realizados</small>
                    </span>
                    <span>
                      {number(d.pending)}
                      <small> pendientes</small>
                    </span>
                    <span data-overdue={d.overdue > 0}>
                      {number(d.overdue)}
                      <small> vencidos</small>
                    </span>
                    <strong>{score}</strong>
                    {!changed && (
                      <span className={history.status + ' ' + s.original}>
                        <FileCheck2 size={15} aria-hidden />
                        Original
                      </span>
                    )}
                    <ChevronRight size={16} aria-hidden />
                  </button>
                  {changed && (
                    <button
                      type="button"
                      ref={expanded ? focus : undefined}
                      className={history.status + ' ' + s.showChanges}
                      data-changed="true"
                      aria-expanded={expanded}
                      aria-label={
                        changeCount(d.recalculations) + ' del ' + date
                      }
                      onClick={() => go(page, expanded ? undefined : d.day)}>
                      <History size={15} aria-hidden />
                      {changeCount(d.recalculations)}
                      <ChevronDown size={13} aria-hidden />
                    </button>
                  )}
                  {expanded && (
                    <div className={history.quick + ' ' + s.audit}>
                      <ChecklistRecalculations
                        versions={d.versions}
                        inline
                        key={d.revision}
                        propertyId={propertyId}
                        day={d.day}
                        returnTo={propertyChecklistHref(propertyId, 'cierres', {
                          ...query,
                          desde: from,
                          hasta: to,
                          fila: d.day,
                        })}
                      />
                    </div>
                  )}
                </div>
              );
            })}
            {days.length > size && (
              <HistoryPager
                count={days.length}
                size={size}
                page={page}
                go={go}
              />
            )}
          </div>
        </div>
      )}
    </section>
  );
}
