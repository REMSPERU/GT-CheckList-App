'use client';

import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { Camera, Check, ChevronDown, MapPin, QrCode } from 'lucide-react';
import {
  CHECKLIST_LOCATION_LABELS,
  type ChecklistLocationStatus,
} from '@/types/checklist-verification';
import { answerSections } from '@/lib/checklist-components';
import type {
  AdminChecklistAnswerItem as Answer,
  AdminChecklistResponseRow,
} from '@/types/admin';
import { formatWeight } from '@/utils/checklist-score';
import s from './checklist-review-detail.module.css';

interface ReviewProps {
  response: AdminChecklistResponseRow;
  record: ReactNode;
  gallery: ReactNode;
  weights: Map<string, number>;
  offsets: Map<string, number>;
  reason: string | null;
  optional: boolean;
  photo: number;
  selectPhoto: (index: number) => void;
  openPhoto: (index: number) => void;
}

const shortTime = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function reduceMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// Measure the current height before replacing content, including a transition in flight.
function useHeightTransition(ref: RefObject<HTMLElement | null>) {
  const previous = useRef<number | null>(null);
  const motion = useRef<Animation | null>(null);
  function prepare() {
    const element = ref.current;
    if (!element) return;
    previous.current = reduceMotion()
      ? null
      : element.getBoundingClientRect().height;
    motion.current?.cancel();
  }
  useLayoutEffect(() => {
    const element = ref.current;
    const from = previous.current;
    if (!element || from === null) return;
    previous.current = null;
    const to = element.getBoundingClientRect().height;
    if (Math.abs(to - from) < 1) return;
    motion.current = element.animate(
      [{ height: from + 'px' }, { height: to + 'px' }],
      { duration: 220, easing: 'cubic-bezier(.24,.75,.24,1)' },
    );
  });
  return prepare;
}

type Panel = 'qr' | 'location' | 'details';
interface ReviewHeaderProps {
  navigation: ReactNode;
  identity: ReactNode;
  outcome: ReactNode;
  name: string | null;
  submittedAt: string | null;
  qr: ReactNode;
  location: ReactNode;
  status?: ChecklistLocationStatus;
  details: ReactNode;
}

export function ReviewHeader({
  navigation,
  identity,
  outcome,
  name,
  submittedAt,
  qr,
  location,
  status,
  details,
}: ReviewHeaderProps) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [open, setOpen] = useState(false);
  const reveal = useRef<HTMLDivElement>(null);
  const preparePanel = useHeightTransition(reveal);
  const [dismissed, setDismissed] = useState(false);
  const id = useId();
  const initials = name
    ?.split(/\s+/)
    .slice(0, 2)
    .map(word => word[0])
    .join('')
    .toLocaleUpperCase('es-PE');
  function toggle(key: Panel) {
    setDismissed(true);
    preparePanel();
    setOpen(!open || panel !== key);
    setPanel(key);
  }
  function dismiss() {
    preparePanel();
    setOpen(false);
    setDismissed(true);
  }
  function indicator(
    key: 'qr' | 'location',
    text: string,
    state: ChecklistLocationStatus,
  ) {
    const Icon = key === 'qr' ? QrCode : MapPin;
    return (
      <button
        type="button"
        className={s.indicator}
        data-status={state}
        aria-label={text}
        aria-controls={id}
        aria-expanded={open && panel === key}
        onClick={() => toggle(key)}
        onPointerEnter={() => setDismissed(false)}
        onFocus={() => setDismissed(false)}>
        <Icon size={18} strokeWidth={2} aria-hidden />
        <span aria-hidden className={s.mark}>
          {state === 'within' ? (
            <Check size={10} strokeWidth={3.5} />
          ) : state === 'outside' ? (
            '!'
          ) : (
            '?'
          )}
        </span>
        {!open && !dismissed && (
          <span className={s.hint} aria-hidden>
            {text}
          </span>
        )}
      </button>
    );
  }
  return (
    <div
      className={s.heading}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          dismiss();
        }
      }}>
      <div className={s.toolbar}>
        {navigation}
        <div className={s.actions}>
          {qr && indicator('qr', 'QR verificado', 'within')}
          {location &&
            status &&
            indicator('location', CHECKLIST_LOCATION_LABELS[status], status)}
          <button
            className={s.detailsButton}
            type="button"
            onClick={() => toggle('details')}
            aria-controls={id}
            aria-expanded={open && panel === 'details'}>
            Datos del registro <ChevronDown size={15} aria-hidden />
          </button>
        </div>
      </div>
      <div className={s.summary}>
        {identity}
        <div className={s.byline}>
          {initials && (
            <span aria-hidden className={s.initials}>
              {initials}
            </span>
          )}
          <strong>
            <span className="sr-only">Registrado por </span>
            {name ?? 'Sin identificar'}
          </strong>
          {submittedAt && (
            <time dateTime={submittedAt}>
              <span className="sr-only">Registro en Lima </span>
              {shortTime.format(new Date(submittedAt))}
            </time>
          )}
        </div>
        {outcome}
      </div>
      <div
        id={id}
        ref={reveal}
        className={s.reveal}
        inert={!open}
        data-open={open}>
        {panel && (
          <div
            key={panel}
            className={s.panel}
            data-status={panel === 'location' ? status : undefined}>
            {panel === 'details' ? (
              details
            ) : (
              <dl>{panel === 'qr' ? qr : location}</dl>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function ReviewScore({
  percent,
  label,
  tone,
}: {
  percent: number | null;
  label: string;
  tone: string;
}) {
  return (
    <div className={s.score} data-tone={tone}>
      <div className={s.value}>
        <span>Operatividad</span>
        <strong>{percent === null ? '—' : formatWeight(percent) + ' %'}</strong>
      </div>
      <b>{label}</b>
    </div>
  );
}

interface Group {
  id: 'observed' | 'ok' | 'pending' | 'recorded';
  name: string;
  rows: Answer[];
}

function reviewGroups(
  rows: Answer[],
  optional: boolean,
  standby: boolean,
): Group[] {
  if (optional)
    return [
      {
        id: 'recorded',
        name: standby ? 'Preguntas no requeridas' : 'Respuestas registradas',
        rows,
      },
    ];
  return [
    {
      id: 'observed',
      name: 'Con observaciones',
      rows: rows.filter(a => a.status_ok === false),
    },
    {
      id: 'pending',
      name: 'Sin respuesta',
      rows: rows.filter(a => a.status_ok === null),
    },
    {
      id: 'ok',
      name: 'Conformes',
      rows: rows.filter(a => a.status_ok === true),
    },
  ];
}

function QuestionGroup({
  group,
  props,
  showPhoto,
  expanded,
}: {
  group: Group;
  props: ReviewProps;
  showPhoto: (index: number) => void;
  expanded: boolean;
}) {
  const { weights, offsets, photo, response, reason } = props;
  const [open, setOpen] = useState(expanded);
  const id = useId();
  const scored =
    response.estado_operatividad !== 'stand_by' &&
    response.estado_operatividad !== 'inoperativo';
  return (
    <section className={s.group} data-kind={group.id}>
      <h3>
        <button
          type="button"
          aria-controls={id}
          aria-expanded={open}
          onClick={() => setOpen(!open)}>
          <span aria-hidden />
          {group.name} <b>{group.rows.length}</b>
          <ChevronDown size={16} aria-hidden />
        </button>
      </h3>
      <div id={id} className={s.fold} inert={!open}>
        <div>
          {answerSections(group.rows).map(({ title, rows }) => (
            <div key={title}>
              {title && <h4 className={s.component}>{title}</h4>}
              {rows.map(a => {
                const weight = weights.get(a.pregunta_id);
                const start = offsets.get(a.pregunta_id) ?? 0;
                const count = a.fotos?.length ?? 0;
                const active = photo >= start && photo < start + count;
                const comment = reason === null && a.observacion?.trim();
                return (
                  <article
                    key={a.pregunta_id}
                    data-current={active}
                    className={s.item}>
                    <span className={s.number}>
                      <span className="sr-only">Pregunta </span>
                      {a.orden ?? '—'}
                    </span>
                    <div className={s.prompt}>
                      <h4>{a.pregunta}</h4>
                      {scored && weight !== undefined && (
                        <span>Peso {formatWeight(weight)} %</span>
                      )}
                    </div>
                    {(comment || count > 0) && (
                      <div className={s.comment}>
                        {comment && <p>{comment}</p>}
                        {count > 0 && (
                          <button
                            type="button"
                            onClick={() => showPhoto(active ? photo : start)}
                            aria-label={
                              'Ver foto de la pregunta ' +
                              (a.orden ?? a.pregunta)
                            }>
                            <Camera size={15} aria-hidden />
                            {active
                              ? 'Ampliar'
                              : count === 1
                                ? 'Ver foto'
                                : count + ' fotos'}
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function ReviewDetail(props: ReviewProps) {
  const {
    response,
    record,
    gallery,
    optional,
    reason,
    photo,
    selectPhoto,
    openPhoto,
  } = props;
  const { answers } = response;
  const [withPhotos, setWithPhotos] = useState(false);
  const galleryRef = useRef<HTMLDivElement>(null);
  const questions = useRef<HTMLElement>(null);
  const others = useRef<HTMLDivElement>(null);
  const prepareQuestions = useHeightTransition(questions);
  const prepareOthers = useHeightTransition(others);
  const standby = response.estado_operatividad === 'stand_by';
  const down = response.estado_operatividad === 'inoperativo';
  const photographed = answers.filter(a => a.fotos?.length);
  const groups = reviewGroups(
    withPhotos ? photographed : answers,
    optional,
    standby,
  ).filter(g => g.rows.length);
  function togglePhotos() {
    prepareQuestions();
    prepareOthers();
    if (!withPhotos && photo < response.generalPhotos.length) {
      const first =
        photographed.find(a => a.status_ok === false) ?? photographed[0];
      if (first) selectPhoto(props.offsets.get(first.pregunta_id) ?? photo);
    }
    setWithPhotos(!withPhotos);
  }
  function showPhoto(index: number) {
    if (index === photo) return openPhoto(index);
    selectPhoto(index);
    const panel = galleryRef.current;
    const behavior = reduceMotion() ? 'instant' : 'smooth';
    if (panel && panel.getBoundingClientRect().top > window.innerHeight - 150)
      panel.scrollIntoView({ block: 'nearest', behavior });
    else if (panel && panel.getBoundingClientRect().bottom < 190)
      panel.scrollIntoView({ block: 'start', behavior });
  }
  const primary = groups[0];
  const notice = !!reason || down || standby;
  return (
    <div className={s.review}>
      <section aria-label="Resultado del checklist" className={s.record}>
        {record}
      </section>
      <div className={s.board} data-gallery={!!gallery}>
        <section
          ref={questions}
          className={s.questions}
          aria-label="Preguntas del checklist">
          <header>
            <h2>
              Preguntas <span>{answers.length}</span>
            </h2>
            {photographed.length > 0 &&
              photographed.length < answers.length && (
                <button
                  type="button"
                  aria-pressed={withPhotos}
                  onClick={togglePhotos}>
                  <Camera size={15} aria-hidden /> Con fotos{' '}
                  <b>{photographed.length}</b>
                </button>
              )}
          </header>
          {notice && (
            <div className={s.notice} data-down={down}>
              <h3>
                {down
                  ? 'Motivo de inoperatividad'
                  : standby
                    ? response.stand_by_verificado
                      ? 'Stand by verificado'
                      : 'Stand by'
                    : 'Comentario'}
              </h3>
              {reason ? (
                <p>{reason}</p>
              ) : down ? (
                <p>Sin motivo registrado</p>
              ) : (
                optional && <p>No se requieren respuestas.</p>
              )}
            </div>
          )}
          {primary ? (
            <QuestionGroup
              key={primary.id + String(withPhotos)}
              props={props}
              group={primary}
              expanded={!optional || withPhotos}
              showPhoto={showPhoto}
            />
          ) : (
            !notice && <p className={s.noItems}>Sin preguntas registradas</p>
          )}
        </section>
        {gallery && (
          <div ref={galleryRef} className={s.gallery}>
            {gallery}
          </div>
        )}
        <div ref={others} className={s.more}>
          {groups.length > 1 && (
            <div className={s.rest}>
              {groups.slice(1).map(group => (
                <QuestionGroup
                  key={group.id + String(withPhotos)}
                  props={props}
                  group={group}
                  expanded={group.id !== 'ok' || group.rows.length <= 6}
                  showPhoto={showPhoto}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
