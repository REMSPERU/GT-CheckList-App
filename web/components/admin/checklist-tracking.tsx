'use client';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { shiftDay } from '@/lib/checklist-period';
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
        <strong>Diarios del inmueble</strong>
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
export function DayDetail({
  entry,
  today,
}: {
  entry: PersonDay;
  today: string;
}) {
  const r = entry.site;
  return (
    <div className={s.inlineDay}>
      {(entry.other > 0 || entry.first_time || entry.last_time) && (
        <div className={s.personal}>
          <div className={s.stats}>
            {entry.other > 0 && (
              <span>
                Otras frecuencias<b>{entry.other}</b>
              </span>
            )}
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
              <strong>Avance del inmueble</strong>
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
export function monday(d: string) {
  return shiftDay(d, -((new Date(d).getUTCDay() + 6) % 7));
}
