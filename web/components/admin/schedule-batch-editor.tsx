'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react';
import { limaDay } from '@/lib/checklist-period';
import {
  applySchedules,
  type Pattern,
  type ScheduleTarget as Target,
} from '@/services/admin/checklist-schedule-batch';
import {
  ScheduleDateFields,
  ScheduleTimeFields,
  ScheduleFrequencyField,
  ScheduleWorkDaysField,
} from './schedule-rule-fields';
import { HistoryPager } from './history-controls';
import { frequency } from './checklist-review';
import { FilterPicker } from './operation-subcategory-picker';
import s from './schedule-batch.module.css';

const fields = {
  frequency: 'Frecuencia',
  time: 'Horario',
  days: 'Días laborables',
  times: 'Veces por activo',
  dates: 'Vigencia',
  status: 'Estado',
};
type Field = keyof typeof fields;
const keys = Object.keys(fields) as Field[];
const dayNames = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
export const hours = (p: Pattern) =>
  p.window_start.slice(0, 5) + ' – ' + p.window_end.slice(0, 5);
export function days(d: number[] | null) {
  if (!d?.length) return 'Calendario general';
  const set = Array.from(new Set(d)).sort();
  if (set.length === 7) return 'Todos los días';
  if (set.length > 2 && set.at(-1)! - set[0] === set.length - 1)
    return dayNames[set[0] - 1] + ' a ' + dayNames[set.at(-1)! - 1];
  return set.map(n => dayNames[n - 1]).join(', ');
}
const date = (day: string) => day.split('-').reverse().join('/');
function label(p: Pattern, k: Field) {
  switch (k) {
    case 'frequency':
      return frequency[p.frequency];
    case 'time':
      return hours(p);
    case 'days':
      return days(p.work_days);
    case 'times':
      return String(p.occurrences_per_day);
    case 'dates':
      return (
        date(p.start_date) +
        (p.end_date ? ' – ' + date(p.end_date) : ' · Sin fin')
      );
    case 'status':
      return p.is_active ? 'Activa' : 'Pausada';
  }
}
export const targetKey = (t: Target) => t.property_id + ':' + t.equipamento_id;
function merge(
  before: Pattern | null,
  draft: Pattern,
  enabled: Set<Field>,
): Pattern {
  if (!before) return draft;
  return {
    frequency: enabled.has('frequency') ? draft.frequency : before.frequency,
    occurrences_per_day: enabled.has('times')
      ? draft.occurrences_per_day
      : before.occurrences_per_day,
    work_days: enabled.has('days') ? draft.work_days : before.work_days,
    window_start: enabled.has('time')
      ? draft.window_start
      : before.window_start,
    window_end: enabled.has('time') ? draft.window_end : before.window_end,
    start_date: enabled.has('dates') ? draft.start_date : before.start_date,
    end_date: enabled.has('dates') ? draft.end_date : before.end_date,
    is_active: enabled.has('status') ? draft.is_active : before.is_active,
  };
}
export function BatchEditor({
  targets,
  sources,
  cancel,
  saved,
}: {
  targets: Target[];
  sources: Target[];
  cancel: () => void;
  saved: (n: number) => void;
}) {
  const today = limaDay();
  const fresh = targets.filter(t => !t.rule).length;
  const existing = targets.length - fresh;
  const initial = targets.find(t => t.rule)?.rule;
  const [draft, setDraft] = useState<Pattern>({
    frequency: initial?.frequency ?? 'DIARIA',
    window_start: initial?.window_start.slice(0, 5) ?? '08:00',
    window_end: initial?.window_end.slice(0, 5) ?? '18:00',
    work_days: initial?.work_days ?? null,
    occurrences_per_day: initial?.occurrences_per_day ?? 1,
    start_date: today,
    end_date: null,
    is_active: true,
  });
  const [source, setSource] = useState('');
  const [enabled, setEnabled] = useState(new Set<Field>(existing ? [] : keys));
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const lock = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const sites = new Set(targets.map(t => t.property_id)).size;
  useEffect(() => {
    const el = root.current;
    if (el && el.getBoundingClientRect().top < 56)
      el.scrollIntoView({
        block: 'start',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'instant'
          : 'smooth',
      });
  }, [review, page]);
  const options = sources.filter(
    t => t.rule && t.assets > 0 && t.template !== 'missing',
  );
  const changes = targets
    .map(target => {
      const after = merge(target.rule, draft, enabled);
      const changed = keys.filter(
        k => !target.rule || label(target.rule, k) !== label(after, k),
      );
      return { target, after, changed };
    })
    .filter(x => x.changed.length);
  function toggle(k: Field) {
    const next = new Set(enabled);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    setEnabled(next);
  }
  function update(p: Partial<Pattern>) {
    setDraft({ ...draft, ...p });
    setSource('');
  }
  function copy(key: string) {
    const rule = options.find(t => targetKey(t) === key)?.rule;
    if (!rule) return;
    setDraft({
      ...draft,
      frequency: rule.frequency,
      window_start: rule.window_start.slice(0, 5),
      window_end: rule.window_end.slice(0, 5),
      work_days: rule.work_days,
      occurrences_per_day: rule.occurrences_per_day,
    });
    setEnabled(
      new Set<Field>([...enabled, 'frequency', 'time', 'days', 'times']),
    );
    setSource(key);
  }
  const invalid = changes.some(
    ({ after: p }) =>
      p.window_start >= p.window_end ||
      !Number.isInteger(p.occurrences_per_day) ||
      p.occurrences_per_day < 1 ||
      p.occurrences_per_day > 24 ||
      !p.start_date ||
      (p.end_date && p.end_date < p.start_date),
  );
  async function save() {
    if (lock.current || failure || invalid || !changes.length) return;
    lock.current = true;
    setBusy(true);
    try {
      await applySchedules(changes);
      saved(changes.length);
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'No se pudo guardar.');
      lock.current = false;
      setBusy(false);
    }
  }
  const show = (k: Field) => !!fresh || enabled.has(k);
  return (
    <div ref={root} className={s.editor}>
      <div className={s.bar}>
        <button
          className={s.back}
          disabled={busy}
          onClick={review && !failure ? () => setReview(false) : cancel}>
          <ArrowLeft size={16} />
          {review && !failure ? 'Editar cambios' : 'Programaciones'}
        </button>
        <span>
          {sites} {sites === 1 ? 'inmueble' : 'inmuebles'} · {targets.length}{' '}
          {targets.length === 1 ? 'selección' : 'selecciones'}
        </span>
      </div>
      <div className={s.banner}>
        <div>
          <h2>{review ? 'Revisar cambios' : 'Programación en grupo'}</h2>
          <p>
            {fresh} por crear · {changes.length - fresh} por actualizar ·{' '}
            {targets.length - changes.length} sin cambios
          </p>
        </div>
        {review ? (
          <button disabled={busy || !!failure} onClick={save}>
            <Check size={16} />
            {busy ? 'Guardando…' : 'Guardar cambios'}
          </button>
        ) : (
          <button
            disabled={!changes.length || invalid}
            onClick={() => {
              setPage(0);
              setReview(true);
            }}>
            Revisar cambios <ArrowRight size={15} />
          </button>
        )}
      </div>
      {failure && (
        <p role="alert" className={s.warn}>
          {failure}
        </p>
      )}
      {review ? (
        <div className={s.review}>
          {changes
            .slice(page * 5, page * 5 + 5)
            .map(({ target: t, after, changed }) => (
              <section key={targetKey(t)}>
                <header>
                  <div>
                    <strong>{t.property_name}</strong>
                    <small>
                      {t.type_name} · {t.assets} activos
                    </small>
                  </div>
                  <b>{t.rule ? 'Actualizar' : 'Crear'}</b>
                </header>
                {changed.map(k => (
                  <div className={s.diff} key={k}>
                    <span>{fields[k]}</span>
                    <span>{t.rule ? label(t.rule, k) : '—'}</span>
                    <ArrowRight size={14} />
                    <strong>{label(after, k)}</strong>
                  </div>
                ))}
              </section>
            ))}
          <HistoryPager
            size={5}
            count={changes.length}
            label="cambios"
            page={page}
            go={setPage}
          />
        </div>
      ) : (
        <div className={s.layout}>
          <div className={s.form}>
            {options.length > 0 && (
              <FilterPicker
                className={s.copy}
                label="Copiar horario y frecuencia"
                noun="programación"
                allLabel="Usar una programación como base"
                required
                options={options.map(t => ({
                  key: targetKey(t),
                  name: t.property_name + ' · ' + t.type_name,
                }))}
                value={source}
                onChange={copy}
              />
            )}
            {existing > 0 && (
              <div>
                <h3>Modificar en programaciones existentes</h3>
                <div className={s.chips}>
                  {keys.map(k => (
                    <button
                      key={k}
                      aria-pressed={enabled.has(k)}
                      onClick={() => toggle(k)}>
                      {enabled.has(k) && <Check size={14} />}
                      {fields[k]}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {!!fresh && (
              <h3>
                {existing
                  ? 'Las nuevas usarán todos estos valores'
                  : 'Nuevas programaciones'}
              </h3>
            )}
            {show('frequency') && (
              <ScheduleFrequencyField
                value={draft.frequency}
                onChange={frequency => update({ frequency })}
              />
            )}
            {show('time') && (
              <ScheduleTimeFields
                start={draft.window_start}
                end={draft.window_end}
                onStartChange={window_start => update({ window_start })}
                onEndChange={window_end => update({ window_end })}
              />
            )}
            {show('days') && (
              <ScheduleWorkDaysField
                value={draft.work_days ?? []}
                onChange={days =>
                  update({ work_days: days.length ? days : null })
                }
              />
            )}
            {show('times') && (
              <label className={s.times}>
                Veces por activo
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={draft.occurrences_per_day || ''}
                  onChange={e =>
                    update({ occurrences_per_day: Number(e.target.value) })
                  }
                />
              </label>
            )}
            {show('dates') && (
              <ScheduleDateFields
                start={draft.start_date}
                end={draft.end_date ?? ''}
                onStartChange={v => update({ start_date: v || today })}
                onEndChange={v => update({ end_date: v || null })}
              />
            )}
            {show('status') && (
              <div className={s.chips}>
                {[true, false].map(active => (
                  <button
                    key={String(active)}
                    aria-pressed={draft.is_active === active}
                    onClick={() => update({ is_active: active })}>
                    {active ? 'Activa' : 'Pausada'}
                  </button>
                ))}
              </div>
            )}
            {invalid && (
              <p className={s.warn} role="alert">
                Revisa el horario, la vigencia y las veces por activo (1 a 24).
              </p>
            )}
          </div>
          <aside className={s.selection}>
            <h3>Selección</h3>
            {targets.map(t => (
              <div key={targetKey(t)}>
                <strong>{t.property_name}</strong>
                <span>
                  {t.type_name} · {t.assets} activos
                </span>
                <small>
                  {t.rule
                    ? frequency[t.rule.frequency] + ' · ' + hours(t.rule)
                    : 'Sin programación'}
                </small>
              </div>
            ))}
          </aside>
        </div>
      )}
    </div>
  );
}
