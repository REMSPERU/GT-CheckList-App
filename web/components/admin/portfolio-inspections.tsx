'use client';
import { LoadingPanel } from '@/components/ui/request-status';
import { useCallback, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useChecklistReport } from '@/hooks/use-checklist-report';
import { useInspectionDates } from '@/hooks/admin/use-inspection-dates';
import { shiftDay } from '@/lib/checklist-period';
import { getAssignments } from './inspection-data';
import { InspectionViews, type Inspection } from './inspection-views';
import { DateField } from './schedule-rule-fields';
import { SearchBox } from './checklist-review';
import { FilterPicker } from './operation-subcategory-picker';
import type { AdminPropertyRow } from '@/types/admin';
import s from './inspection-workspace.module.css';
import r from './property-responses.module.css';
import p from './checklist-portfolio.module.css';

const route = '/admin/checklist/extraordinarios';
const date = new Intl.DateTimeFormat('es-PE', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
export function PortfolioInspections({
  properties,
  open,
}: {
  properties: AdminPropertyRow[];
  open: (id: string) => void;
}) {
  const { today, monday, sunday, day, changeWeek, setDay } =
    useInspectionDates(true);
  const [status, setStatus] = useState(''),
    [search, setSearch] = useState(''),
    [selected, select] = useState(''),
    [choose, setChoose] = useState(false);
  function move(n: number) {
    changeWeek(n ? shiftDay(monday, n * 7) : '');
    select('');
  }
  const load = useCallback(
    async (signal: AbortSignal) => {
      const sites = new Map(properties.map(site => [site.id, site.name]));
      const result: (Inspection & { siteId: string; responseId?: string })[] =
        [];
      for (let i = 0; ; i += 500) {
        const data = await getAssignments(
          { start: monday, end: sunday, signal },
          i,
          500,
        );
        for (const row of data) {
          const id = row.asset?.id_property;
          if (!id || !sites.has(id)) continue;
          const technician = row.technician;
          const name =
            [technician?.first_name, technician?.last_name]
              .filter(Boolean)
              .join(' ') ||
            technician?.email ||
            'Sin identificar';
          result.push({
            id: row.id,
            person: { key: row.technician_id, name },
            asset: {
              key: row.asset_id,
              name: row.asset?.codigo || 'Sin código',
              category: sites.get(id)!,
            },
            start: row.start_date,
            end: row.end_date,
            reason: row.reason,
            done: !!row.response,
            siteId: id,
            responseId: row.response?.id,
          });
        }
        if (data.length < 500) break;
      }
      return result;
    },
    [monday, sunday, properties],
  );
  const { state, refresh } = useChecklistReport(load, 'global');
  const agenda = route + '?semana=' + monday + (day ? '&dia=' + day : '');
  const rows = (state?.report ?? [])
    .filter(row =>
      [row.asset.category, row.asset.name, row.reason, row.person.name]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase()),
    )
    .map(row => ({
      ...row,
      manageHref: agenda + '&inmueble=' + row.siteId + '&inspeccion=' + row.id,
      href: row.responseId
        ? '/admin/checklist/' +
          row.responseId +
          '?returnTo=' +
          encodeURIComponent(agenda)
        : undefined,
    }));
  return (
    <section className={s.workspace}>
      <div className={p.bar}>
        <h2>Agenda de inspecciones</h2>
        <button
          className={s.primary}
          aria-expanded={choose}
          onClick={() => setChoose(!choose)}>
          <Plus size={16} />
          Nueva inspección
        </button>
      </div>
      {choose && (
        <div className={r.controls}>
          <strong>Selecciona el inmueble</strong>
          <FilterPicker
            className={r.picker}
            required
            allLabel="Buscar inmueble"
            label="Inmueble de la inspección"
            noun="inmueble"
            value=""
            options={properties.map(site => ({
              key: site.id,
              name: site.name,
            }))}
            onChange={id => open(id)}
          />
          <button onClick={() => setChoose(false)}>Cancelar</button>
        </div>
      )}
      <div className={p.bar}>
        <div className={s.weekHead}>
          <div>
            <button aria-label="Semana anterior" onClick={() => move(-1)}>
              <ChevronLeft size={16} />
            </button>
            <button onClick={() => move(0)}>Hoy</button>
            <button aria-label="Semana siguiente" onClick={() => move(1)}>
              <ChevronRight size={16} />
            </button>
          </div>
          <DateField
            label="Ir a fecha"
            value={day || monday}
            allowClear={false}
            caption={
              day
                ? date.format(Date.parse(day))
                : date.formatRange(new Date(monday), new Date(sunday))
            }
            onChange={d => {
              setDay(d);
              select('');
            }}
          />
        </div>
        <SearchBox
          live
          value={search}
          onChange={setSearch}
          placeholder="Buscar inmueble, activo, motivo o técnico"
        />
      </div>
      {state?.error ? (
        <p role="alert">
          No se pudo cargar la agenda.{' '}
          <button onClick={refresh}>Reintentar</button>
        </p>
      ) : !state?.report ? (
        <LoadingPanel>Cargando inspecciones…</LoadingPanel>
      ) : (
        <InspectionViews
          busy={false}
          rows={rows}
          today={today}
          monday={monday}
          day={day}
          changeDay={setDay}
          status={status}
          changeStatus={setStatus}
          team={[]}
          selected={selected}
          select={select}
        />
      )}
    </section>
  );
}
