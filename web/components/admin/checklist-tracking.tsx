'use client';
import { Fragment, useState, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { TrackingInbox, useTrackingRead } from './tracking-inbox';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import Link from 'next/link';
import {
  ChevronDown,
  ArrowUpRight,
  Search,
  MessageSquareText,
  UserRoundMinus,
  Minus,
} from 'lucide-react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { useLimaDay } from '@/hooks/use-checklist-report';
import { shiftDay, validDay } from '@/lib/checklist-period';
import { SearchableMultiSelectField } from '@/components/ui/searchable-multi-select-field';
import { ClosurePicker } from './closure-picker';
import s from './checklist-tracking.module.css';

type Item = {
  id: string;
  name: string;
  d: string;
  category: string;
  specialty: string;
  frequency: string;
  total: number;
  done: number;
  overdue: number;
  last_time: string | null;
  deadline: string | null;
};
export type Data = {
  auditors: { id: string; name: string; sites: string[] }[];
  days: string[];
  items: Item[];
  team: {
    tech: string;
    person: string;
    reason: Reason | null;
    id: string;
    d: string;
    n: number;
    other: number;
    first_time: string | null;
    last_time: string | null;
  }[];
};
type Reason = { message: string; sent: string };
export const sentDate = new Intl.DateTimeFormat('es-PE', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Lima',
});
export function options(rows: [string, string][]) {
  return Array.from(new Map(rows), ([value, label]) => ({ value, label })).sort(
    (a, b) => a.label.localeCompare(b.label, 'es'),
  );
}
export const states = [
  'Todos',
  'Por justificar',
  'En curso',
  'Con diarios',
  'Justificado',
];
const sum = (rows: Item[], field: 'done' | 'total' | 'overdue') =>
  rows.reduce((n, r) => n + r[field], 0);
const date = (d: string) =>
  new Date(d + 'T12:00:00').toLocaleDateString('es-PE', {
    day: 'numeric',
    month: 'short',
  });
const percent = (done: number, total: number) =>
  Number(((100 * done) / total).toFixed(2)) + ' %';
export function group(items: Item[], team: Data['team']) {
  const peopleBySite = new Map<string, Data['team']>();
  for (const person of team) {
    const key = person.id + person.d;
    const roster = peopleBySite.get(key);
    if (roster) roster.push(person);
    else peopleBySite.set(key, [person]);
  }
  const groups = new Map<string, Item[]>();
  for (const r of items) {
    const k = r.id + r.d;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }
  return Array.from(groups.values())
    .map(rows => {
      const daily = rows.filter(r => r.frequency === 'DIARIA'),
        other = rows.filter(r => r.frequency !== 'DIARIA');
      const total = sum(daily, 'total'),
        done = sum(daily, 'done'),
        overdue = sum(daily, 'overdue'),
        extra = sum(other, 'done');
      return {
        ...rows[0],
        team: peopleBySite.get(rows[0].id + rows[0].d) ?? [],
        daily,
        other,
        total,
        done,
        extra,

        overdue,
        pending: total - done - overdue,
      };
    })
    .filter(r => r.total)
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}
type Site = ReturnType<typeof group>[number];
function Detail({ r }: { r: Site }) {
  const { user } = useAdminSession();
  return (
    <div className={s.detail}>
      <div className={s.line}>
        <strong>
          {r.name} · {date(r.d)}
        </strong>
        <Link
          prefetch={false}
          href={
            '/admin/inmuebles/' +
            r.id +
            '?tab=checklists&range=day&cutoff=' +
            r.d
          }>
          {user?.role === 'AUDITOR' ? 'Ver respuestas' : 'Ver cumplimiento'}{' '}
          <ArrowUpRight size={15} />
        </Link>
      </div>
      <div className={s.breakdown} data-mixed={!!(r.pending && r.overdue)}>
        <div>
          <span>Tipo de checklist</span>
          <span>Realizados</span>
          {r.pending > 0 && r.overdue > 0 && <span>En curso</span>}
          <span>{r.pending && !r.overdue ? 'En curso' : 'Vencidos'}</span>
        </div>
        {r.daily.map((i, k) => (
          <div key={k}>
            <span>{i.category}</span>
            <b>
              {i.done} de {i.total}
            </b>
            {r.pending > 0 && r.overdue > 0 && (
              <span>{i.total - i.done - i.overdue}</span>
            )}
            <span>
              {r.pending && !r.overdue
                ? i.total - i.done - i.overdue
                : i.overdue}
            </span>
          </div>
        ))}
      </div>
      {r.extra > 0 && (
        <div className={s.extra}>
          <b>Otras frecuencias</b>
          {r.other.map((i, k) => (
            <span key={k}>
              {i.category} · {i.frequency.toLowerCase()} <b>{i.done}</b>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function byTechnician(sites: Site[], today: string) {
  return sites
    .flatMap(site =>
      site.team.map(person => ({
        ...person,
        site,
        key: person.tech + site.id,
        state: person.n > 0 ? 3 : site.d === today ? 2 : person.reason ? 4 : 1,
      })),
    )
    .sort((a, b) => a.state - b.state || a.person.localeCompare(b.person));
}
export type PersonDay = ReturnType<typeof byTechnician>[number];
export function DayDetail({ entry, today }: { entry: PersonDay; today: string }) {
  const r = entry.site;
  return (
    <div className={s.expanded}>
      <div className={s.personal}>
        <div className={s.line}>
          <strong>{entry.person}</strong>
          <span>{date(entry.d)}</span>
          <span data-state={entry.state}>{states[entry.state]}</span>
        </div>
        <div className={s.stats}>
          <span>
            Diarios<b>{entry.n}</b>
          </span>
          <span>
            Otras frecuencias<b>{entry.other}</b>
          </span>
          {entry.first_time && (
            <span>
              Primero<b>{entry.first_time}</b>
            </span>
          )}
          {entry.last_time && (
            <span>
              Último<b>{entry.last_time}</b>
            </span>
          )}
        </div>
      </div>
      {entry.reason && (
        <div className={s.reason}>
          <MessageSquareText size={17} aria-hidden />
          <div>
            <div className={s.line}>
              <strong>
                {entry.n
                  ? 'Justificación previa al registro de diarios'
                  : 'Justificación del técnico'}
              </strong>
              <span>
                Enviada el {sentDate.format(new Date(entry.reason.sent))}
              </span>
            </div>
            <p>{entry.reason.message}</p>
          </div>
        </div>
      )}
      <div className={s.columns}>
        <aside>
          <div className={s.summary}>
            <div
              className={s.ring}
              style={{
                background:
                  'conic-gradient(#46d3ab ' +
                  (100 * r.done) / r.total +
                  '%, #ffbf5d 0 ' +
                  100 * (1 - r.overdue / r.total) +
                  '%, #fb8682 0)',
              }}>
              <div>
                <b>{percent(r.done, r.total)}</b>
                {r.done} de {r.total}
              </div>
            </div>
            <div>
              <strong>Diarios del inmueble</strong>
              <span data-state="3">
                Realizados <b>{r.done}</b>
              </span>
              <span data-state="2">
                En curso <b>{r.pending}</b>
              </span>
              <span data-state="1">
                Vencidos <b>{r.overdue}</b>
              </span>
            </div>
          </div>
          <div className={s.team}>
            {byTechnician([r], today).map(t => (
              <div key={t.tech}>
                <span>{t.person}</span>
                <span data-state={t.state}>
                  {!t.n
                    ? states[t.state]
                    : t.n + ' ' + (t.n === 1 ? 'diario' : 'diarios')}
                </span>
              </div>
            ))}
          </div>
        </aside>
        <Detail r={r} />
      </div>
    </div>
  );
}
function Tracker({
  all,
  auditors,
  target,
  day,
  focusDay,
  onFocusDay,
  today,
  initial,
}: {
  all: Site[];
  auditors: Data['auditors'] | null;
  target: string;
  day: string;
  focusDay: string;
  onFocusDay: (d: string) => void;
  today: string;
  initial: string;
}) {
  const [filter, applyFilter] = useState({ end: focusDay, value: 0 });
  const status = filter.end === focusDay ? filter.value : 0;
  const setStatus = (value: number) => applyFilter({ end: focusDay, value });
  const [search, find] = useState(initial);
  const [active, select] = useState(target);
  const [chosenAuditors, pickAuditors] = useState<string[]>([]);
  const scopedSites = new Set(
    auditors?.filter(a => chosenAuditors.includes(a.id)).flatMap(a => a.sites),
  );
  const scoped = !chosenAuditors.length
    ? all
    : all.filter(t => scopedSites.has(t.id));
  const [properties, pickProperties] = useState<string[]>([]);
  const [technicians, pickTechnicians] = useState<string[]>([]);
  const buildings = options(scoped.map(t => [t.id, t.name]));
  const matches = (id: string) => !properties.length || properties.includes(id);
  const available = scoped.filter(t => matches(t.id));
  const workers = options(
    available.flatMap(s =>
      s.team.map((t): [string, string] => [t.tech, t.person]),
    ),
  );
  // No mantener una selección invisible si cambia la semana o se revoca un inmueble.
  const validFilters = [
    [chosenAuditors, auditors?.map(a => a.id) ?? [], pickAuditors],
    [properties, buildings.map(b => b.value), pickProperties],
    [technicians, workers.map(w => w.value), pickTechnicians],
  ] as const;
  for (const [selection, ids, update] of validFilters) {
    const kept = selection.filter(id => ids.includes(id));
    if (kept.length !== selection.length) update(kept);
  }
  const resetRow = () => {
    select('');
    setStatus(0);
  };
  const normalized = (text: string) =>
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

  const query = normalized(search.trim());
  const dates = Array.from({ length: 7 }, (_, i) => shiftDay(monday(day), i));
  const team = byTechnician(available, today).filter(
    t =>
      (!technicians.length || technicians.includes(t.tech)) &&
      normalized(t.person + ' ' + t.site.name).includes(query),
  );
  const people = new Map<string, Map<string, PersonDay>>();
  for (const t of team) {
    if (!people.has(t.key)) people.set(t.key, new Map());
    people.get(t.key)!.set(t.d, t);
  }
  const pendingByDay = new Map(
    dates.map(d => [d, team.filter(t => t.d === d && t.state === 1).length]),
  );
  const rows = Array.from(people.values())
    .map(history => {
      const current = history.get(focusDay);
      const rep = current || Array.from(history.values())[0];
      return {
        history,
        current,
        rep,
        pending: dates.filter(d => history.get(d)?.state === 1),
      };
    })
    .sort(
      (a, b) =>
        (a.current?.state ?? 5) - (b.current?.state ?? 5) ||
        b.pending.length - a.pending.length ||
        a.rep.person.localeCompare(b.rep.person),
    );
  const missing = available.filter(
    r =>
      !technicians.length &&
      r.d === focusDay &&
      !r.team.length &&
      normalized(r.name).includes(query),
  );
  const visible = rows.filter(r => !status || r.current?.state === status);

  const toggle = (t: PersonDay) => {
    if (focusDay !== t.d) {
      onFocusDay(t.d);
      setStatus(0);
    }
    select(active === t.key + t.d ? '' : t.key + t.d);
  };
  return (
    <>
      <div className={s.tools} data-admin={!!auditors}>
        <label className={s.search}>
          <Search size={16} />
          <input
            type="search"
            value={search}
            placeholder="Buscar técnico o inmueble"
            aria-label="Buscar técnico o inmueble"
            onChange={e => {
              find(e.target.value);
              select('');
              setStatus(0);
            }}
          />
        </label>
        {auditors && (
          <SearchableMultiSelectField
            groupSelection
            placeholder="Todos los auditores"
            ariaLabel="Auditores"
            options={options(auditors.map(a => [a.id, a.name]))}
            values={chosenAuditors}
            onChange={ids => {
              pickAuditors(ids);
              pickProperties([]);
              pickTechnicians([]);
              resetRow();
            }}
          />
        )}
        <SearchableMultiSelectField
          groupSelection
          placeholder="Todos los inmuebles"
          ariaLabel="Inmuebles"
          values={properties}
          options={buildings}
          onChange={values => {
            pickProperties(values);
            pickTechnicians(current =>
              current.filter(id =>
                scoped.some(
                  site =>
                    (!values.length || values.includes(site.id)) &&
                    site.team.some(t => t.tech === id),
                ),
              ),
            );
            resetRow();
          }}
        />
        <SearchableMultiSelectField
          groupSelection
          placeholder="Todos los técnicos"
          ariaLabel="Técnicos"
          values={technicians}
          options={workers}
          onChange={values => {
            pickTechnicians(values);
            resetRow();
          }}
        />
      </div>
      <div className={s.line}>
        <div
          className={s.filters}
          role="group"
          aria-label={'Estado del ' + date(focusDay)}>
          <strong className={s.dayCaption}>{date(focusDay)}</strong>
          {states.map((name, i) => {
            const count = rows.filter(t => !i || t.current?.state === i).length;
            if (!count && i !== status && i !== 1) return null;
            return (
              <button
                key={name}
                disabled={!count && i !== status}
                aria-pressed={i === status}
                onClick={() => {
                  setStatus(i);
                  select('');
                }}>
                <span data-state={i}>
                  {i === 4 && <MessageSquareText size={15} aria-hidden />}
                  {name}
                </span>
                <b>{count}</b>
              </button>
            );
          })}
        </div>
        <div className={s.key}>
          {team.some(t => t.state === 4) &&
            !rows.some(t => t.current?.state === 4) &&
            status !== 4 && (
              <span className={s.justKey}>
                <MessageSquareText size={14} aria-hidden />
                Justificado
              </span>
            )}
          <span>
            <Minus size={15} aria-hidden /> Sin programación o asignación
          </span>
        </div>
      </div>
      <div
        className={s.box}
        hidden={!visible.length && !!missing.length && !status}>
        {visible.length > 0 ? (
          <>
            <div className={s.scroller}>
              <table
                className={s.week}
                aria-label="Diarios realizados por técnico">
                <thead>
                  <tr>
                    <th scope="col">Técnico e inmueble</th>
                    <th scope="col">Estado · {date(focusDay)}</th>
                    {dates.map(d => (
                      <th
                        scope="col"
                        key={d}
                        className={d === focusDay ? s.anchor : undefined}>
                        <button
                          className={s.dayButton}
                          disabled={d > today}
                          aria-pressed={d === focusDay}
                          data-pending={(pendingByDay.get(d) ?? 0) > 0}
                          title={
                            d > today
                              ? undefined
                              : date(d) +
                                ' · ' +
                                pendingByDay.get(d) +
                                ' por justificar'
                          }
                          aria-label={
                            d > today
                              ? date(d)
                              : date(d) +
                                ', ' +
                                pendingByDay.get(d) +
                                ' por justificar'
                          }
                          onClick={() => {
                            onFocusDay(d);
                            resetRow();
                          }}>
                          <span>
                            {new Date(d + 'T12:00:00').toLocaleDateString(
                              'es-PE',
                              { weekday: 'short' },
                            )}
                          </span>
                          <b>{d.slice(-2)}</b>
                        </button>
                      </th>
                    ))}
                    <th scope="col">Sin justificar</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map(({ history, current, rep, pending }) => {
                    const selected = Array.from(history.values()).find(
                      t => t.d === focusDay && active === t.key + t.d,
                    );
                    const target =
                      current ||
                      [...history.values()].sort((a, b) =>
                        b.d.localeCompare(a.d),
                      )[0];
                    return (
                      <Fragment key={rep.key}>
                        <tr
                          id={selected ? 'tracking-detail' : undefined}
                          className={selected ? s.selected : undefined}>
                          <th scope="row">
                            <button
                              className={s.person}
                              aria-expanded={!!selected}
                              onClick={() =>
                                selected ? select('') : toggle(target)
                              }>
                              <ChevronDown size={16} />
                              <span>
                                {rep.person}
                                <small>{rep.site.name}</small>
                              </span>
                            </button>
                          </th>
                          <td>
                            {current ? (
                              <span data-state={current.state}>
                                {states[current.state]}
                              </span>
                            ) : (
                              <span>—</span>
                            )}
                          </td>
                          {dates.map(d => {
                            const t = history.get(d);
                            return (
                              <td
                                key={d}
                                className={
                                  d === focusDay ? s.anchor : undefined
                                }>
                                {t ? (
                                  <button
                                    aria-expanded={t === selected}
                                    aria-label={
                                      t.person +
                                      ', ' +
                                      t.site.name +
                                      ', ' +
                                      date(d) +
                                      ', ' +
                                      t.n +
                                      ' diarios, ' +
                                      states[t.state]
                                    }
                                    data-level={t.state}
                                    title={
                                      t.state === 4
                                        ? 'Ver justificación de ' + t.person
                                        : undefined
                                    }
                                    onClick={() => toggle(t)}>
                                    {t.state === 4 ? (
                                      <>
                                        <MessageSquareText
                                          size={15}
                                          aria-hidden
                                        />
                                        <span className="sr-only">
                                          Justificación
                                        </span>
                                      </>
                                    ) : (
                                      t.n
                                    )}
                                  </button>
                                ) : (
                                  '—'
                                )}
                              </td>
                            );
                          })}
                          <td>
                            <span className={s.compactLabel}>
                              Sin justificar ·{' '}
                            </span>
                            {pending.length ? (
                              <span
                                className={s.pendingTotal}
                                title={pending.map(d => date(d)).join(', ')}>
                                <b>{pending.length}</b>{' '}
                                {pending.length === 1 ? 'día' : 'días'}
                                <span className="sr-only">
                                  {' '}
                                  ({pending.map(d => date(d)).join(', ')})
                                </span>
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                        {selected && (
                          <tr>
                            <td colSpan={10} className={s.drawer}>
                              <DayDetail entry={selected} today={today} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : !missing.length || status ? (
          <p className={s.legend}>
            {query || status || technicians.length || properties.length
              ? 'Sin coincidencias'
              : 'Sin checklists diarios esta semana.'}
          </p>
        ) : null}
      </div>
      {!status && missing.length > 0 && (
        <details className={s.missing}>
          <summary>
            <UserRoundMinus size={17} aria-hidden />
            <strong>Inmuebles sin técnico asignado</strong>
            <b>{missing.length}</b>
            <ChevronDown size={16} aria-hidden />
          </summary>
          <div>
            {missing.map(r => (
              <Link
                key={r.id}
                href={
                  '/admin/inmuebles/' +
                  r.id +
                  '?tab=checklists&range=day&cutoff=' +
                  focusDay
                }>
                {r.name}
                <ArrowUpRight size={15} />
              </Link>
            ))}
          </div>
        </details>
      )}
    </>
  );
}
export function monday(d: string) {
  return shiftDay(d, -((new Date(d).getUTCDay() + 6) % 7));
}
export default function ChecklistTracking({
  auditor,
  initial,
  cutoff,
  change,
}: {
  auditor: boolean;
  initial: string;
  cutoff: string;
  change: (args: Record<string, string>) => void;
}) {
  const params = useSearchParams();
  const notice = auditor ? params.get('caso') || '' : '';
  const target = notice.split('.')[0];
  const today = useLimaDay(),
    requested = validDay(cutoff) && cutoff <= today ? cutoff : today;
  const start = monday(requested);
  const day = start === monday(today) ? today : shiftDay(start, 6);
  const [selection, selectDay] = useState({
    requested,
    date: requested,
    target: notice,
  });
  const focusDay =
    selection.requested === requested && selection.target === notice
      ? selection.date
      : requested;
  function focus(date: string) {
    selectDay({ requested, date, target: notice });
  }
  const [retry, retryLoad] = useState(0);
  const [result, set] = useState<{
    day: string;
    notice: string;
    data?: Data;
  }>();
  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    let loading = false;
    async function refresh() {
      if (document.hidden || loading) return;
      loading = true;
      const { data, error } = await getSupabaseClient()
        .rpc('checklist_tracking', { p_date: day })
        .abortSignal(controller.signal);
      loading = false;
      if (controller.signal.aborted) return;
      set({ day, notice, data: error ? undefined : data });
      timer = window.setTimeout(refresh, 60000);
    }
    function resume() {
      if (!document.hidden) {
        window.clearTimeout(timer);
        void refresh();
      }
    }
    document.addEventListener('visibilitychange', resume);
    void refresh();
    return () => {
      document.removeEventListener('visibilitychange', resume);
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [day, notice, retry]);
  const current = result?.day === day && result.notice === notice;
  const data = current ? result.data : undefined;
  const ready = !!data;
  useTrackingRead(notice, ready);
  useEffect(() => {
    if (target && ready)
      document
        .getElementById('tracking-detail')
        ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [target, notice, ready]);
  return (
    <div className={s.tracking}>
      <div className={s.line}>
        <div className={s.title}>
          <h2>Seguimiento</h2>
        </div>
        <ClosurePicker
          weekStart={start}
          days={result?.data?.days || []}
          selected={focusDay}
          today={today}
          label="Semana de seguimiento"
          onChange={date => {
            if (monday(date) === start) return focus(date);
            selectDay({ requested: date, date, target: '' });
            change({
              caso: '',
              avisos: '',
              cutoff: date === today ? '' : date,
              range: 'day',
            });
          }}
        />
      </div>
      {auditor && (
        <TrackingInbox
          open={params.get('avisos') === '1'}
          onOpen={item => {
            change({
              cutoff: item.work_day,
              caso:
                item.technician +
                item.property_id +
                item.work_day +
                '.' +
                item.id,
              avisos: '',
              buscar: '',
            });
          }}
        />
      )}
      {current && !data ? (
        <p role="alert">
          No se pudo consultar el seguimiento.{' '}
          <button className={s.retry} onClick={() => retryLoad(n => n + 1)}>
            Reintentar
          </button>
        </p>
      ) : (
        <div className={s.content} aria-busy={!data}>
          {result?.data && (
            <Tracker
              all={group(result.data.items, result.data.team)}
              day={result.day}
              focusDay={data ? focusDay : result.day}
              onFocusDay={focus}
              today={today}
              auditors={auditor ? null : result.data.auditors}
              target={target}
              key={initial + notice}
              initial={initial}
            />
          )}
          {!result?.data && !data && (
            <p role="status">Consultando registros…</p>
          )}
        </div>
      )}
    </div>
  );
}
