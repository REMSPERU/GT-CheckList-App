import { useEffect, useState, type ReactNode } from 'react';
import { Check, Copy, MapPin, QrCode } from 'lucide-react';
import type { AdminChecklistResponseRow } from '@/types/admin';
import type { ChecklistLocationStatus } from '@/types/checklist-verification';
import { limaTimestamp } from '@/utils/date';
import s from './checklist-record-activity.module.css';

const timeZone = 'America/Lima';
const day = new Intl.DateTimeFormat('es-PE', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone,
});
const clock = new Intl.DateTimeFormat('es-PE', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  timeZone,
});

function SubmissionId({ value }: { value: string }) {
  const [state, setState] = useState<'ready' | 'copied' | 'manual'>('ready');
  useEffect(() => {
    if (state !== 'copied') return;
    const timer = window.setTimeout(() => setState('ready'), 2000);
    return () => window.clearTimeout(timer);
  }, [state]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState('copied');
    } catch {
      setState('manual');
    }
  }
  if (state === 'manual')
    return (
      <input
        aria-label="ID de envío"
        readOnly
        value={value}
        onFocus={e => e.currentTarget.select()}
      />
    );
  const copied = state === 'copied';
  const Icon = copied ? Check : Copy;
  return (
    <button
      type="button"
      title={value}
      onClick={copy}
      aria-label="Copiar ID de envío">
      <Icon size={14} aria-hidden />
      <span aria-live="polite">{copied ? 'Copiado' : 'Copiar ID'}</span>
    </button>
  );
}

interface ActivityProps {
  response: AdminChecklistResponseRow;
  duration: string;
  qr: ReactNode;
  location: ReactNode;
  status?: ChecklistLocationStatus;
}

export function RecordActivity({
  response,
  duration,
  qr,
  location,
  status,
}: ActivityProps) {
  const events = [
    ['Inicio', response.form_started_at],
    ['Primera interacción', response.first_interaction_at],
    ['Registro', response.submitted_at],
    ['Sincronización', response.received_at],
  ].map(([label, value]) => {
    const date =
      value && Number.isFinite(Date.parse(value)) ? new Date(value) : null;
    return { label, date, dateLabel: date && day.format(date) };
  });
  const dates = new Set(events.map(e => e.dateLabel).filter(Boolean));
  const count = response.interaction_count;
  const verified = !!(qr || location);
  return (
    <div className={s.activity} data-verified={verified}>
      <div>
        <div className={s.caption}>
          <span>
            {dates.size === 1 && (
              <strong>{events.find(e => e.date)?.dateLabel} · </strong>
            )}
            Hora de Lima
          </span>
          <SubmissionId value={response.client_submission_id || response.id} />
        </div>
        <ol className={s.events}>
          {events.map(({ label, date, dateLabel }) => (
            <li key={label} data-known={!!date}>
              <span>{label}</span>
              {date ? (
                <time
                  dateTime={date.toISOString()}
                  title={limaTimestamp(date.toISOString())}>
                  {clock.format(date)}
                  {dates.size > 1 && <small>{dateLabel}</small>}
                </time>
              ) : (
                <span aria-label="Sin registro">—</span>
              )}
            </li>
          ))}
        </ol>
        {(response.duration_seconds != null || count != null) && (
          <div className={s.metrics}>
            {response.duration_seconds != null && (
              <span>
                Duración <strong>{duration}</strong>
              </span>
            )}
            {count != null && (
              <span>
                <strong>{count}</strong>{' '}
                {count === 1 ? 'interacción' : 'interacciones'}
              </span>
            )}
          </div>
        )}
      </div>
      {verified && (
        <div className={s.verifications}>
          {qr && (
            <div>
              <QrCode aria-hidden size={17} />
              <dl>{qr}</dl>
            </div>
          )}
          {location && (
            <div data-status={status}>
              <MapPin aria-hidden size={17} />
              <dl>{location}</dl>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
