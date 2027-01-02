'use client';

import { SourceImage } from '@/components/ui/source-image';

import { percent } from './property-metrics';
import { Fragment, useEffect, useRef, useState } from 'react';
import { ViewChecklistLink } from './view-checklist-link';
import { ChevronLeft, ChevronRight, Expand, MapPinOff } from 'lucide-react';
import {
  responseOutcome,
  sharedResponseReason,
} from '@/lib/checklist-response-reason';
import { propertyChecklistResponseHref } from '@/lib/property-checklist-routes';
import type {
  AdminChecklistPhotoRef,
  AdminChecklistResponseRow,
} from '@/types/admin';
import { CHECKLIST_LOCATION_LABELS } from '@/types/checklist-verification';
import { limaTimestamp } from '@/utils/date';
import { calendar, frequency } from './checklist-review';
import s from './response-evidence-preview.module.css';

type Row = AdminChecklistResponseRow;
interface PreviewProps {
  sameDay: boolean;
  byScore?: boolean;
  items: Row[];
  propertyId?: string;
  location: boolean;
  returnTo: string;
  open: string;
  onSelect: (id: string) => void;
}

const shortDate = new Intl.DateTimeFormat('es-PE', {
  day: '2-digit',
  month: '2-digit',
  year: '2-digit',
  timeZone: 'America/Lima',
});
const clock = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function imageRef(photo: AdminChecklistPhotoRef, label: string) {
  const url = photo.public_url || photo.publicUrl || photo.url;
  return {
    label,
    url:
      url && /^https?:\/\//i.test(url) && !url.includes('file_not_found')
        ? url
        : null,
  };
}

function Photo({ url, label }: ReturnType<typeof imageRef>) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) return <span>Foto no disponible</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      aria-label={'Ampliar foto · ' + label}>
      <SourceImage src={url} alt={label} onError={() => setFailed(true)} />
      <Expand size={30} aria-hidden />
    </a>
  );
}

function Evidence({ row }: { row: Row }) {
  const [index, setIndex] = useState(0);
  const photos = [
    ...row.generalPhotos.map(photo => imageRef(photo, 'Foto general')),
    ...row.answers.flatMap(answer =>
      (answer.fotos ?? []).map(photo => imageRef(photo, answer.pregunta)),
    ),
  ];
  const current = Math.min(index, photos.length - 1);
  const selected = photos[current];
  return (
    <figure className={s.evidence}>
      <div className={s.photo}>
        {selected ? (
          <Photo {...selected} key={selected.url + '-' + current} />
        ) : (
          <span>Sin fotos</span>
        )}
      </div>
      {selected && (
        <figcaption>
          <span title={selected.label}>{selected.label}</span>
          {photos.length > 1 && (
            <div>
              <button
                type="button"
                disabled={!current}
                aria-label="Foto anterior"
                onClick={() => setIndex(current - 1)}>
                <ChevronLeft size={16} aria-hidden />
              </button>
              {current + 1} de {photos.length}
              <button
                type="button"
                disabled={current === photos.length - 1}
                aria-label="Foto siguiente"
                onClick={() => setIndex(current + 1)}>
                <ChevronRight size={16} aria-hidden />
              </button>
            </div>
          )}
        </figcaption>
      )}
    </figure>
  );
}

function Notes({ row }: { row: Row }) {
  const reason = sharedResponseReason(row);
  if (reason)
    return (
      <div className={s.notes}>
        <strong>Motivo</strong>
        <p>{reason}</p>
      </div>
    );
  const issues =
    reason === null
      ? row.answers.filter(
          answer => answer.status_ok === false || answer.observacion?.trim(),
        )
      : [];
  if (issues.length)
    return (
      <div className={s.notes}>
        <strong>{issues.length === 1 ? 'Observación' : 'Observaciones'}</strong>
        {issues.slice(0, 2).map((answer, i) => (
          <p key={i} title={answer.pregunta}>
            {answer.observacion?.trim() && (
              <span className={s.question}>{answer.pregunta}</span>
            )}
            {answer.observacion?.trim() || answer.pregunta}
          </p>
        ))}
        {issues.length > 2 && (
          <small>+ {issues.length - 2} en el checklist</small>
        )}
      </div>
    );
  if (row.estado_operatividad === 'stand_by')
    return row.stand_by_verificado ? <p>Stand by verificado</p> : null;
  if (row.estado_operatividad === 'inoperativo')
    return <p>Sin motivo registrado</p>;
  return null;
}

function authorName(row: Row) {
  const name = row.user_created_name?.trim();
  return !name || name === row.user_created || /^[a-f0-9-]{36}$/i.test(name)
    ? 'Sin identificar'
    : name;
}

export function ResponseEvidencePreview({
  sameDay,
  byScore,
  items,
  propertyId,
  location,
  returnTo,
  open,
  onSelect,
}: PreviewProps) {
  const current = Math.max(
    0,
    items.findIndex(item => item.id === open),
  );
  const row = items[current];
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = active.current;
    const tray = button?.parentElement;
    if (!button || !tray) return;
    // Keep the active item visible without moving the page when filters change.
    const item = button.getBoundingClientRect();
    const bounds = tray.getBoundingClientRect();
    tray.scrollBy({
      top:
        Math.max(0, item.bottom - bounds.bottom) +
        Math.min(0, item.top - bounds.top),
      left:
        Math.max(0, item.right - bounds.right) +
        Math.min(0, item.left - bounds.left),
    });
  }, [current, row?.id]);
  if (!row) return null;
  const { tone, label, score } = responseOutcome(row);
  const alert = location && row.verification?.location?.status;
  const period =
    row.frequency === 'EXTRAORDINARIA'
      ? 'Extraordinaria'
      : (frequency[row.frequency ?? ''] ?? row.frequency);
  const back =
    returnTo + (returnTo.includes('?') ? '&' : '?') + 'respuesta=' + row.id;
  const href = propertyId
    ? propertyChecklistResponseHref(propertyId, row.id, back)
    : '/admin/checklist/' + row.id + '?returnTo=' + encodeURIComponent(back);
  return (
    <div className={s.inbox}>
      <div className={s.tray} role="group" aria-label="Seleccionar respuesta">
        {items.map((item, i) => {
          const result = responseOutcome(item);
          const date = item.submitted_at ? new Date(item.submitted_at) : null;
          const previous = items[i - 1]?.submitted_at;
          const day = date ? calendar.format(date) : 'Sin fecha';
          const first =
            !previous || day !== calendar.format(new Date(previous));
          return (
            <Fragment key={item.id}>
              {!sameDay && !byScore && first && (
                <div className={s.day}>{day}</div>
              )}
              <button
                ref={i === current ? active : undefined}
                type="button"
                data-tone={result.tone}
                aria-pressed={current === i}
                onClick={() => onSelect(item.id)}>
                <strong>{item.equipo_codigo || 'Sin código'}</strong>
                <time dateTime={item.submitted_at ?? undefined}>
                  {date &&
                    byScore &&
                    !sameDay &&
                    shortDate.format(date) + ' · '}
                  {date ? clock.format(date) : '—'}
                </time>
                <span
                  title={
                    propertyId ? undefined : (item.building_name ?? undefined)
                  }>
                  {propertyId
                    ? authorName(item)
                    : item.building_name || 'Sin inmueble'}
                </span>
                <span className={s.rowStatus} title={result.label}>
                  <span className={s.shortDay}>
                    {date && !sameDay ? day : ''}
                  </span>
                  <span className="sr-only">{result.label}</span>
                  <b className={s.percent}>{percent(result.score)}</b>
                  <i aria-hidden />
                </span>
              </button>
            </Fragment>
          );
        })}
      </div>
      <article className={s.detail} data-tone={tone}>
        <header>
          <div aria-live="polite">
            <h3>{row.equipo_codigo || 'Sin código'}</h3>
            <p>
              {[
                !propertyId && row.building_name,
                row.equipamento_nombre,
                period,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <ViewChecklistLink href={href} />
        </header>
        <div className={s.body}>
          <Evidence key={row.id} row={row} />
          <div className={s.data}>
            <div className={s.outcome}>
              <span>{label}</span>
              {score !== null && (
                <strong className={s.percent}>{percent(score)}</strong>
              )}
            </div>
            <dl>
              <div>
                <dt>Técnico</dt>
                <dd>{authorName(row)}</dd>
              </div>
              <div>
                <dt>Registro</dt>
                <dd>{limaTimestamp(row.submitted_at)}</dd>
              </div>
              {!propertyId && (
                <div>
                  <dt>Evidencias</dt>
                  <dd>
                    {row.total_photos === 1
                      ? '1 foto'
                      : (row.total_photos ?? 0) + ' fotos'}{' '}
                    ·{' '}
                    {row.total_observed === 1
                      ? '1 observación'
                      : (row.total_observed ?? 0) + ' observaciones'}
                  </dd>
                </div>
              )}
              {tone !== 'down' &&
                tone !== 'reserve' &&
                !!row.answers.length && (
                  <div>
                    <dt>Preguntas conformes</dt>
                    <dd>
                      {row.answers.filter(a => a.status_ok === true).length} de{' '}
                      {row.answers.length}
                    </dd>
                  </div>
                )}
            </dl>
            {(alert === 'outside' || alert === 'unconfirmed') && (
              <div className={s.alert} data-outside={alert === 'outside'}>
                <MapPinOff size={14} aria-hidden />
                {CHECKLIST_LOCATION_LABELS[alert]}
              </div>
            )}
            <Notes row={row} />
          </div>
        </div>
      </article>
    </div>
  );
}
