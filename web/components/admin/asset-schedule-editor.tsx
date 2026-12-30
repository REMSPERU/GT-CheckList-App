'use client';

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, RotateCcw, X } from 'lucide-react';

import { saveScheduleOverride } from '@/hooks/admin/use-schedule-overrides';
import {
  effectiveRule,
  hasChanges,
  revisionAt,
  type ScheduleHistory,
  type ScheduleRevision,
  type ScheduleChanges,
} from '@/lib/checklist-schedule-override';
import type { AdminChecklistScheduleRow as Rule } from '@/types/admin';
import type { ScheduleTarget } from './schedule-checklist-scope';
import { frequency } from './checklist-review';
import {
  ScheduleFrequencyField,
  ScheduleTimeFields,
  ScheduleWorkDaysField,
} from './schedule-rule-fields';
import s from './asset-schedule-editor.module.css';

interface ScheduleAssets {
  open: (asset: ScheduleTarget) => void;
  changes: Map<string, string>;
}
const AssetContext = createContext<ScheduleAssets | null>(null);
export function useAssetSchedules() {
  return useContext(AssetContext);
}

const time = (r: Rule) =>
  r.window_start.slice(0, 5) + ' – ' + r.window_end.slice(0, 5);
const shortDays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
export function dayText(days: number[] | null) {
  if (!days?.length) return 'Calendario general';
  const sorted = [...days].sort((a, b) => a - b);
  if (days.length === 7) return 'Todos los días';
  if (
    days.length > 2 &&
    sorted[sorted.length - 1] - sorted[0] === sorted.length - 1
  )
    return (
      shortDays[sorted[0] - 1] +
      ' a ' +
      shortDays[sorted[sorted.length - 1] - 1].toLowerCase()
    );
  return sorted.map(n => shortDays[n - 1]).join(', ');
}
const dayKey = (days: number[] | null) =>
  [...(days ?? [])].sort((a, b) => a - b).join(',');
const reset: ScheduleChanges = {
  frequency: null,
  window_start: null,
  window_end: null,
  work_days: null,
};

export function AssetScheduleEditor({
  asset,
  rule,
  revision,
  title,
  onClose,
}: {
  asset: ScheduleTarget;
  rule: Rule;
  revision?: ScheduleRevision;
  title: string;
  onClose: (reload: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const current = effectiveRule(rule, revision);
  const custom = hasChanges(revision);
  const [freq, setFreq] = useState<Rule['frequency']>(current.frequency);
  const [start, setStart] = useState(current.window_start.slice(0, 5));
  const [end, setEnd] = useState(current.window_end.slice(0, 5));
  const [days, setDays] = useState(current.work_days ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dismiss = () => onClose(Boolean(error));
  const [restore, setRestore] = useState(false);
  const modifiedTime =
    start !== rule.window_start.slice(0, 5) ||
    end !== rule.window_end.slice(0, 5);
  const changed =
    freq !== current.frequency ||
    start !== current.window_start.slice(0, 5) ||
    end !== current.window_end.slice(0, 5) ||
    dayKey(days) !== dayKey(current.work_days);
  const changes: ScheduleChanges = {
    frequency: freq !== rule.frequency ? freq : null,
    window_start: modifiedTime ? start : null,
    window_end: modifiedTime ? end : null,
    work_days:
      days.length && dayKey(days) !== dayKey(rule.work_days) ? days : null,
  };
  const restoring = restore || (custom && changed && !hasChanges(changes));
  const invalid = !restore && start >= end;
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  async function save() {
    if (busy || invalid || (!restore && !changed)) return;
    setBusy(true);
    setError('');
    try {
      await saveScheduleOverride(
        rule.id,
        asset.id,
        revision?.id ?? null,
        restoring ? reset : changes,
        asset.vrfNumber,
      );
      onClose(true);
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : 'No se pudo guardar.');
    }
  }
  return (
    <dialog
      className={s.dialog}
      ref={ref}
      aria-labelledby="asset-schedule-title"
      onCancel={e => {
        e.preventDefault();
        if (!busy) dismiss();
      }}>
      <form
        onSubmit={e => {
          e.preventDefault();
          void save();
        }}>
        <header>
          <div>
            <span>{title}</span>
            <h2 id="asset-schedule-title">Programación de {asset.code}</h2>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={dismiss}
            disabled={busy}>
            <X size={19} />
          </button>
        </header>
        <div className={s.content}>
          <div className={s.baseline}>
            <span>Programación del inmueble</span>
            <div>
              <strong>{frequency[rule.frequency]}</strong>
              <span>
                {time(rule) === '00:00 – 23:59' ? 'Todo el día' : time(rule)}
              </span>
              <span>{dayText(rule.work_days)}</span>
            </div>
          </div>
          {restore ? (
            <p className={s.confirm}>
              ¿Volver a usar la programación del inmueble para {asset.code}?
            </p>
          ) : (
            <fieldset disabled={busy}>
              <ScheduleFrequencyField value={freq} onChange={setFreq} />
              <ScheduleTimeFields
                start={start}
                end={end}
                onStartChange={setStart}
                onEndChange={setEnd}
              />
              <ScheduleWorkDaysField
                value={days}
                inherited={dayKey(days) === dayKey(rule.work_days)}
                onChange={d => setDays(d.length ? d : (rule.work_days ?? []))}
                inheritLabel={
                  dayKey(days) !== dayKey(rule.work_days)
                    ? 'Usar días del inmueble'
                    : 'Días del inmueble'
                }
              />
            </fieldset>
          )}
          {(error || invalid) && (
            <p className={s.error} role="alert">
              {error || 'La hora de fin debe ser posterior al inicio.'}
            </p>
          )}
        </div>
        <footer>
          {custom && (
            <button
              type="button"
              className={s.reset}
              onClick={() => setRestore(!restore)}
              disabled={busy}>
              {restore ? (
                <>
                  <ArrowLeft size={14} /> Volver
                </>
              ) : (
                <>
                  <RotateCcw size={14} /> Usar la del inmueble
                </>
              )}
            </button>
          )}
          <button type="button" onClick={dismiss} disabled={busy}>
            Cancelar
          </button>
          <button
            type="submit"
            disabled={busy || invalid || (!restore && !changed)}>
            {busy
              ? 'Guardando…'
              : restoring
                ? 'Restablecer'
                : 'Guardar cambios'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}

export function AssetScheduleSection({
  rule,
  targets,
  title,
  history,
  today,
  refresh,
  children,
}: {
  rule: Rule;
  targets: ScheduleTarget[];
  title: string;
  history: ScheduleHistory;
  today: string;
  refresh: () => void;
  children: ReactNode;
}) {
  const params = useSearchParams();
  const [item, setItem] = useState(() =>
    targets.find(t => t.id === params.get('ajustar')),
  );
  const changes = new Map<string, string>();
  for (const t of targets) {
    const revision = revisionAt(history, rule.id, t.id, today);
    if (!hasChanges(revision)) continue;
    const actual = effectiveRule(rule, revision);
    changes.set(
      t.id,
      [
        revision.frequency && frequency[actual.frequency],
        revision.window_start && time(actual),
        revision.work_days && dayText(actual.work_days),
      ]
        .filter(Boolean)
        .join(' · '),
    );
  }
  function close() {
    setItem(undefined);
    const url = new URL(window.location.href);
    if (url.searchParams.has('ajustar')) {
      url.searchParams.delete('ajustar');
      window.history.replaceState(null, '', url);
    }
  }
  return (
    <AssetContext.Provider value={{ open: setItem, changes }}>
      {children}
      {item && (
        <AssetScheduleEditor
          key={item.id}
          asset={item}
          rule={rule}
          title={title}
          revision={revisionAt(history, rule.id, item.id, today)}
          onClose={reload => {
            close();
            if (reload) refresh();
          }}
        />
      )}
    </AssetContext.Provider>
  );
}
