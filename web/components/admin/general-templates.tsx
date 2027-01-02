'use client';
import { useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Pencil,
  Plus,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  applyGeneralChanges,
  type GeneralQuestion,
  type GeneralChange,
} from '@/services/admin/checklist-general-templates';
import type { ScheduleTarget } from '@/services/admin/checklist-schedule-batch';
import { AddQuestion, QuestionEditor } from './weighted-question-editor';
import {
  questionStats,
  weightedQuestions,
  makeQuestionDraft,
  questionDrafts,
  type QuestionDraft,
} from '@/modules/checklists/domain/questions';
import { HistoryPager } from './history-controls';
import { FilterPicker } from '@/components/ui/filter-picker';
import ui from './checklist-edit.module.css';
import batch from './schedule-batch.module.css';
import s from './general-templates.module.css';

export interface BaseType {
  id: string;
  name: string;
  rows: ScheduleTarget[];
  previous: GeneralQuestion[];
}
function inherited(t: BaseType) {
  return t.rows.filter(r => r.assets > 0 && r.template !== 'property');
}
function own(t: BaseType) {
  return t.rows.filter(r => r.assets > 0 && r.template === 'property');
}
function active(t: BaseType) {
  return t.previous.filter(q => q.active);
}
const properties = (n: number) => (n === 1 ? '1 inmueble' : n + ' inmuebles');
const questions = (n: number) => (n === 1 ? '1 pregunta' : n + ' preguntas');

export function GeneralSummary({
  types,
  manage,
}: {
  types: BaseType[];
  manage: (remove: boolean) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const single = types.length === 1 ? types[0] : null;
  const rows = single ? active(single) : [];
  const existing = types.filter(t => active(t).length > 0);
  const sites = new Set(
    types.flatMap(t => inherited(t).map(r => r.property_id)),
  ).size;
  const title = single ? 'Plantilla general' : 'Plantillas generales';
  const action =
    existing.length === 0 ? 'Crear' : single ? 'Editar' : 'Gestionar';
  return (
    <div className={s.base}>
      <div className={s.line}>
        <div>
          <strong>{title}</strong>
          <small>
            {single
              ? rows.length
                ? questions(rows.length) + ' · ' + properties(sites)
                : 'Sin preguntas · ' + properties(sites)
              : types.length + ' tipos · ' + properties(sites)}
          </small>
        </div>
        <div className={s.actions}>
          {single && !!rows.length && (
            <button
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}>
              {expanded ? 'Ocultar' : 'Ver preguntas'}
              <ChevronDown size={15} />
            </button>
          )}
          <button
            onClick={() => manage(false)}
            aria-label={action + ' ' + title.toLowerCase()}>
            {existing.length ? <Pencil size={14} /> : <Plus size={15} />}
            {action}
          </button>
          {!!existing.length && (
            <button
              aria-label={'Eliminar ' + title.toLowerCase()}
              title={'Eliminar ' + title.toLowerCase()}
              onClick={() => manage(true)}>
              <Trash2 size={15} />
            </button>
          )}
        </div>
      </div>
      {expanded && single && (
        <ol className={s.preview}>
          {rows.map((q, i) => (
            <li key={q.id}>
              <span>{i + 1}</span>
              {q.text}
              <b>{Number((q.weight * 100).toFixed(2))} %</b>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

interface Draft {
  type: BaseType;
  initial: QuestionDraft[];
  rows: QuestionDraft[];
}
function changed(d: Draft) {
  return (
    JSON.stringify(weightedQuestions(d.rows)) !==
    JSON.stringify(weightedQuestions(d.initial))
  );
}
export function GeneralEditor({
  types,
  remove,
  cancel,
  done,
}: {
  types: BaseType[];
  remove: boolean;
  cancel: () => void;
  done: (count: number) => void;
}) {
  const [entries, setEntries] = useState<Draft[]>(() =>
    types.map(type => {
      const initial = questionDrafts(active(type));
      return {
        type,
        initial,
        rows: remove
          ? []
          : initial.length
            ? initial
            : [makeQuestionDraft('', '100')],
      };
    }),
  );
  const [idx, setIndex] = useState(0);
  const [source, setSource] = useState('');
  const [review, setReview] = useState(remove);
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [discard, setDiscard] = useState(false);
  const { type, rows } = entries[idx];
  const dirty = entries.filter(
    d =>
      changed(d) &&
      (d.initial.length ||
        d.rows.length !== 1 ||
        d.rows[0].text.trim() !== '' ||
        d.rows[0].percent !== '100'),
  );
  const valid =
    !!dirty.length && (remove || dirty.every(d => questionStats(d.rows).valid));
  const stats = questionStats(rows);
  const archived = type.previous.filter(
    q => !q.active && !rows.some(r => r.id === q.id),
  );
  const total = new Set(
    dirty.flatMap(d => inherited(d.type).map(t => t.property_id)),
  ).size;
  const blocked =
    remove &&
    dirty.some(d =>
      d.type.rows.some(t => t.template !== 'property' && t.rule?.is_active),
    );
  function change(next: QuestionDraft[]) {
    setEntries(entries.map((d, i) => (i === idx ? { ...d, rows: next } : d)));
    setDiscard(false);
    setError('');
  }
  function copy() {
    const from = entries.find(d => d.type.id === source);
    if (!from) return;
    const used = new Set<string>();
    change(
      from.rows.map(q => {
        const match = rows.find(
          r => r.text.trim() === q.text.trim() && !used.has(r.id),
        );
        if (match) used.add(match.id);
        return { ...q, id: match?.id ?? crypto.randomUUID() };
      }),
    );
    setSource('');
  }
  async function save() {
    if (!valid || busy || blocked) return;
    setBusy(true);
    setError('');
    try {
      const changes: GeneralChange[] = dirty.map(d => ({
        type_id: d.type.id,
        previous: d.type.previous,
        sites: inherited(d.type)
          .map(t => t.property_id)
          .sort(),
        questions: weightedQuestions(d.rows),
      }));
      await applyGeneralChanges(changes);
      done(changes.length);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'No se pudieron guardar las preguntas.',
      );
      setBusy(false);
    }
  }
  const singular = entries.length === 1;
  const title = singular
    ? type.name + ' · Plantilla general'
    : 'Plantillas generales';
  const list = dirty.slice(page * 6, page * 6 + 6);
  return (
    <div className={batch.editor}>
      <div className={batch.bar}>
        <button
          className={batch.back}
          disabled={busy}
          onClick={() => {
            if (review && !remove) {
              setReview(false);
              setError('');
              return;
            }
            if (!remove && dirty.length && !discard) {
              setDiscard(true);
              return;
            }
            cancel();
          }}>
          <ArrowLeft size={16} />
          {discard
            ? 'Descartar cambios'
            : review && !remove
              ? 'Editar preguntas'
              : 'Volver a Plantillas'}
        </button>
        {discard && (
          <button onClick={() => setDiscard(false)}>Seguir editando</button>
        )}
      </div>
      <div className={batch.banner}>
        <div>
          <h2>
            {review
              ? (remove ? 'Eliminar ' : 'Revisar ') +
                (dirty.length === 1
                  ? 'plantilla general'
                  : 'plantillas generales')
              : title}
          </h2>
          <p>
            {review
              ? properties(total) + ' con cambios'
              : singular
                ? properties(inherited(type).length) + ' con plantilla general'
                : entries.length + ' tipos de activo'}
          </p>
        </div>
        <button
          disabled={!valid || busy || blocked}
          className={remove ? batch.delete : undefined}
          onClick={() => {
            if (!review) {
              setPage(0);
              setReview(true);
              setDiscard(false);
            } else void save();
          }}>
          {remove ? (
            <Trash2 size={15} />
          ) : review ? (
            <Check size={16} />
          ) : (
            <ChevronRight size={16} />
          )}
          {busy
            ? 'Guardando…'
            : remove
              ? 'Confirmar eliminación'
              : review
                ? 'Guardar cambios'
                : 'Revisar cambios'}
        </button>
      </div>
      {error && (
        <p className={batch.warn} role="alert">
          {error}
        </p>
      )}
      {blocked && (
        <p className={batch.warn} role="alert">
          Hay programaciones activas que quedarían sin preguntas. Pausa esas
          programaciones antes de eliminar.
        </p>
      )}
      {review ? (
        <div className={batch.review}>
          {list.map(d => (
            <section key={d.type.id}>
              <header>
                <strong>{d.type.name}</strong>
                <b>
                  {remove
                    ? 'Eliminar'
                    : !d.initial.length
                      ? 'Crear'
                      : 'Actualizar'}{' '}
                  · {questions(remove ? d.initial.length : d.rows.length)}
                </b>
              </header>
              <Impact type={d.type} />
              <details>
                <summary>
                  {remove ? 'Preguntas que se retirarán' : 'Preguntas y pesos'}
                </summary>
                <ol className={s.preview}>
                  {(remove ? d.initial : d.rows).map((q, i) => (
                    <li key={q.id}>
                      <span>{i + 1}</span>
                      {q.text}
                      <b>{q.percent} %</b>
                    </li>
                  ))}
                </ol>
              </details>
            </section>
          ))}
          <HistoryPager
            size={6}
            page={page}
            count={dirty.length}
            label="plantillas"
            go={setPage}
          />
        </div>
      ) : (
        <div className={batch.layout}>
          <form
            className={ui.form + ' ' + batch.questions}
            onSubmit={e => e.preventDefault()}>
            <div className={ui.meta}>
              <strong>{type.name}</strong>
              <b>{stats.totalUnits / 100} %</b>
            </div>
            <div className={ui.scroll}>
              {!singular && (
                <div className={ui.reference}>
                  <FilterPicker
                    className={ui.source}
                    label="Copiar preguntas de"
                    noun="tipo de activo"
                    value={source}
                    onChange={setSource}
                    allLabel="Usar preguntas de otro tipo"
                    options={entries
                      .filter(
                        d =>
                          d.type.id !== type.id && questionStats(d.rows).valid,
                      )
                      .map(d => ({ name: d.type.name, key: d.type.id }))}
                  />
                  <button type="button" disabled={!source} onClick={copy}>
                    Copiar
                  </button>
                </div>
              )}
              <QuestionEditor
                reorder
                rows={rows}
                change={change}
                saving={busy}
              />
              <div className={ui.actions}>
                <AddQuestion rows={rows} change={change} saving={busy} />
                {!stats.valid && (
                  <small>Completa las preguntas y distribuye el 100 %.</small>
                )}
              </div>
              {archived.length > 0 && (
                <details className={s.archived}>
                  <summary>Preguntas retiradas ({archived.length})</summary>
                  {archived.map(q => (
                    <div className={batch.bar} key={q.id}>
                      {q.text}
                      <button
                        type="button"
                        onClick={() =>
                          change([
                            ...(rows.length === 1 && !rows[0].text ? [] : rows),
                            ...questionDrafts([q]),
                          ])
                        }>
                        <Undo2 size={15} />
                        Restaurar
                      </button>
                    </div>
                  ))}
                </details>
              )}
            </div>
          </form>
          <div className={s.side}>
            {!singular && (
              <aside className={batch.selection}>
                <h3>Tipos de activo</h3>
                {entries.map((d, i) => (
                  <button
                    key={d.type.id}
                    className={batch.destination}
                    aria-pressed={idx === i}
                    onClick={() => {
                      setIndex(i);
                      setSource('');
                    }}>
                    <strong>{d.type.name}</strong>
                    <small>
                      {dirty.includes(d)
                        ? questionStats(d.rows).valid
                          ? 'Modificada'
                          : 'Incompleta'
                        : d.initial.length
                          ? questions(d.initial.length)
                          : 'Sin plantilla'}
                    </small>
                  </button>
                ))}
              </aside>
            )}
            <div className={s.affected}>
              <h3>Alcance del cambio</h3>
              <Impact type={type} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
function Impact({ type }: { type: BaseType }) {
  const sites = inherited(type),
    custom = own(type);
  return (
    <div className={s.impact}>
      {[sites, custom].map((list, i) => (
        <details key={i} open={i === 1 && list.length > 0 && list.length <= 3}>
          <summary>
            <ChevronRight size={14} />
            {i ? 'Personalizadas sin cambios' : 'Con plantilla general'}
            <strong>{list.length}</strong>
          </summary>
          <div>
            {list.map(r => (
              <span key={r.property_id}>{r.property_name}</span>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}
