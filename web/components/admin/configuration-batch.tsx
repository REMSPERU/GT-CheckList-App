'use client';
import { RequestStatus } from '@/components/ui/request-status';
import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Trash2, Copy } from 'lucide-react';
import {
  readCatalog,
  updateTemplates,
  removeSchedules,
  type CatalogEntry,
  type TemplateChange,
  type ScheduleTarget as Target,
} from '@/services/admin/checklist-schedule-batch';
import { HistoryPager } from './history-controls';
import { frequency } from './checklist-review';
import { FilterPicker } from '@/components/ui/filter-picker';
import { hours, targetKey } from './schedule-batch-editor';
import { AddQuestion, QuestionEditor } from './weighted-question-editor';
import {
  questionDrafts,
  makeQuestionDraft,
  questionStats,
  weightedQuestions,
  type QuestionDraft,
} from '@/modules/checklists/domain/questions';
import ui from './checklist-edit.module.css';
import s from './schedule-batch.module.css';

interface Props {
  targets: Target[];
  templates: boolean;
  remove: boolean;
  cancel: () => void;
  done: (n: number) => void;
}
interface Group {
  name: string;
  destinations: CatalogEntry[];
  initial: QuestionDraft[];
  rows: QuestionDraft[];
}
function signature(c: CatalogEntry) {
  return JSON.stringify(c.questions.map(q => [q.text, q.weight]));
}
// Share a draft only when both the type and the starting questions match.
function prepare(targets: Target[], catalog: CatalogEntry[]) {
  const groups = new Map<string, Group>();
  const lookup = new Map(
    catalog.map(c => [c.property_id + ':' + c.equipamento_id, c]),
  );
  for (const t of targets) {
    const c = lookup.get(targetKey(t));
    if (!c || c.source !== t.template)
      throw new Error(
        'Cambió una plantilla. Vuelve a seleccionar los destinos.',
      );
    const key = c.equipamento_id + signature(c);
    const existing = groups.get(key);
    if (existing) {
      existing.destinations.push(c);
      continue;
    }
    const rows = c.questions.length
      ? questionDrafts(c.questions)
      : [makeQuestionDraft('', '100')];
    groups.set(key, {
      name: t.type_name,
      destinations: [c],
      initial: rows,
      rows,
    });
  }
  return [...groups.values()];
}
function changes(groups: Group[], archive: boolean) {
  const items: TemplateChange[] = [];
  for (const { destinations, initial, rows } of groups) {
    for (const c of destinations) {
      if (
        !archive &&
        c.source === 'property' &&
        JSON.stringify(rows) === JSON.stringify(initial)
      )
        continue;
      const questions = weightedQuestions(rows).map(q => {
        const index = initial.findIndex(b => b.id === q.id);
        return { ...q, id: c.questions[index]?.id ?? q.id };
      });
      items.push({
        property_id: c.property_id,
        equipamento_id: c.equipamento_id,
        source: c.source,
        version: c.version,
        previous: c.questions,
        questions: archive ? [] : questions,
      });
    }
  }
  return items;
}
export function ConfigurationBatch({
  targets,
  templates,
  remove,
  cancel,
  done,
}: Props) {
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [page, setPage] = useState(0);
  const sites = new Set(targets.map(t => t.property_id)).size;
  const [index, setIndex] = useState(0);
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState(remove);
  const [error, setError] = useState('');
  const [discard, setDiscard] = useState(false);
  useEffect(() => {
    if (!templates) return;
    const controller = new AbortController();
    void readCatalog(targets, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        const prepared = prepare(targets, data);
        setGroups(prepared);
        setCatalog(data);
      })
      .catch(e => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [templates, targets]);
  const group = groups[index];
  const rows = group?.rows ?? [];
  const dirty = groups.some(g => g.rows !== g.initial);
  const pending = review ? changes(groups, remove) : [];
  const count = !templates
    ? targets.length
    : review
      ? pending.length
      : groups.reduce(
          (n, g) =>
            n +
            g.destinations.filter(
              c =>
                c.source !== 'property' ||
                JSON.stringify(g.rows) !== JSON.stringify(g.initial),
            ).length,
          0,
        );
  const valid =
    !templates || remove || groups.every(g => questionStats(g.rows).valid);
  const ready = (!templates || !!group) && valid && !!count;
  const sources = catalog.filter(
    c =>
      c.equipamento_id === group?.destinations[0].equipamento_id &&
      c.source === 'property',
  );
  const inherited = catalog.find(
    c =>
      c.equipamento_id === group?.destinations[0].equipamento_id &&
      c.source === 'general',
  );
  if (inherited) sources.unshift(inherited);
  function change(next: QuestionDraft[]) {
    setGroups(groups.map((g, i) => (i === index ? { ...g, rows: next } : g)));
    setError('');
    setDiscard(false);
  }
  function copy() {
    const from = sources.find(t => t.property_id === source);
    if (!from) return;
    const taken = new Set<string>();
    change(
      questionDrafts(from.questions).map(q => {
        const prior =
          group.initial.find(b => !taken.has(b.id) && b.id === q.id) ??
          group.initial.find(
            b => !taken.has(b.id) && b.text.trim() === q.text.trim(),
          );
        if (prior) taken.add(prior.id);
        return { ...q, id: prior?.id ?? crypto.randomUUID() };
      }),
    );
    setSource('');
  }
  async function save() {
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    try {
      if (templates) await updateTemplates(pending, remove);
      else await removeSchedules(targets);
      done(count);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'No se pudieron guardar los cambios.',
      );
      setBusy(false);
    }
  }
  const noun = templates ? 'plantilla' : 'programación';
  const object =
    count === 1 ? noun : templates ? 'plantillas' : 'programaciones';
  const action = remove ? 'Eliminar' : review ? 'Publicar' : 'Revisar cambios';
  const title = remove
    ? 'Eliminar ' + object
    : review
      ? 'Revisar plantillas'
      : 'Preguntas por tipo de activo';
  const incoming = new Map(
    pending.map(x => [x.property_id + ':' + x.equipamento_id, x]),
  );
  const active = targets.filter(t => !templates || incoming.has(targetKey(t)));
  const catalogMap = new Map(
    catalog.map(c => [c.property_id + ':' + c.equipamento_id, c]),
  );
  const blocked =
    remove &&
    templates &&
    active.some(
      t => t.rule?.is_active && !catalogMap.get(targetKey(t))?.general,
    );
  return (
    <div className={s.editor}>
      <div className={s.bar}>
        <button
          className={s.back}
          disabled={busy}
          onClick={() => {
            if (review && !remove) {
              setReview(false);
              setError('');
            } else if (!remove && dirty && !discard) setDiscard(true);
            else cancel();
          }}>
          <ArrowLeft size={16} />
          {discard
            ? 'Descartar cambios'
            : review && !remove
              ? 'Editar preguntas'
              : 'Volver'}
        </button>
        {discard ? (
          <button onClick={() => setDiscard(false)}>Seguir editando</button>
        ) : (
          <span>
            {sites} {sites === 1 ? 'inmueble' : 'inmuebles'} · {targets.length}{' '}
            {targets.length === 1
              ? noun
              : templates
                ? 'plantillas'
                : 'programaciones'}
          </span>
        )}
      </div>
      <div className={s.banner}>
        <div>
          <h2>{title}</h2>
          <p>
            {remove
              ? templates
                ? 'Se conserva el historial de versiones.'
                : 'Se retirarán los horarios y sus excepciones. Se conservan las respuestas.'
              : review
                ? 'Se guardará una versión por destino.'
                : 'Cada tipo conserva sus propias preguntas.'}
          </p>
        </div>
        <button
          className={remove ? s.delete : undefined}
          disabled={!ready || blocked || busy}
          onClick={() => {
            if (review) void save();
            else {
              setDiscard(false);
              setPage(0);
              setReview(true);
            }
          }}>
          {remove ? (
            <Trash2 size={16} />
          ) : review ? (
            <Check size={16} />
          ) : (
            <ArrowRight size={16} />
          )}
          {busy
            ? 'Guardando…'
            : review
              ? action + ' ' + count + ' ' + object
              : action}
        </button>
      </div>
      {error && (
        <p role="alert" className={s.warn}>
          {error}
        </p>
      )}
      {blocked && (
        <p role="alert" className={s.warn}>
          Pausa las programaciones activas que quedarían sin plantilla antes de
          eliminar.
        </p>
      )}
      {templates && !group && !error && (
        <RequestStatus>Cargando preguntas…</RequestStatus>
      )}
      {review ? (
        <div className={s.review}>
          {active.slice(page * 8, page * 8 + 8).map(t => {
            const c = catalogMap.get(targetKey(t));
            const change = incoming.get(targetKey(t));
            return (
              <section key={targetKey(t)}>
                <header>
                  <strong>
                    {t.property_name} · {t.type_name}
                  </strong>
                  <b>
                    {!templates
                      ? t.rule &&
                        frequency[t.rule.frequency] + ' · ' + hours(t.rule!)
                      : remove
                        ? c?.general
                          ? 'Volverá a la general'
                          : t.rule?.is_active
                            ? 'Requiere pausa'
                            : 'Sin plantilla'
                        : (t.template === 'property' ? 'Actualizar' : 'Crear') +
                          ' · v' +
                          ((c?.version ?? 0) + 1)}
                  </b>
                </header>
                {templates && (
                  <details>
                    <summary>
                      {remove ? c?.questions.length : change?.questions.length}{' '}
                      preguntas
                    </summary>
                    {(remove ? c?.questions : change?.questions)?.map(q => (
                      <div key={q.id} className={s.bar}>
                        <span>{q.text}</span>
                        <strong>{Number((100 * q.weight).toFixed(2))} %</strong>
                      </div>
                    ))}
                  </details>
                )}
              </section>
            );
          })}
          <HistoryPager
            size={8}
            page={page}
            count={active.length}
            label={templates ? 'plantillas' : 'programaciones'}
            go={setPage}
          />
        </div>
      ) : (
        group && (
          <div className={s.layout}>
            <form
              className={ui.form + ' ' + s.questions}
              onSubmit={e => e.preventDefault()}>
              <div className={ui.meta}>
                <strong>{group.name}</strong>
                <b>{questionStats(rows).totalUnits / 100} %</b>
              </div>
              <div className={ui.scroll}>
                {sources.length > 0 && (
                  <div className={ui.reference}>
                    <FilterPicker
                      className={ui.source}
                      value={source}
                      onChange={setSource}
                      options={sources.map(c => ({
                        key: c.property_id,
                        name:
                          c.source === 'general'
                            ? 'Plantilla general'
                            : c.property_name,
                      }))}
                      label="Copiar preguntas de"
                      noun="plantilla"
                      allLabel="Usar otra plantilla"
                    />
                    <button type="button" disabled={!source} onClick={copy}>
                      <Copy size={15} /> Copiar
                    </button>
                  </div>
                )}
                <QuestionEditor rows={rows} saving={busy} change={change} />
                <div className={ui.actions}>
                  <AddQuestion rows={rows} saving={busy} change={change} />
                  {!questionStats(rows).valid && (
                    <small>Completa las preguntas y distribuye el 100 %.</small>
                  )}
                </div>
              </div>
            </form>
            <aside className={s.selection}>
              <h3>Destinos</h3>
              {groups.map((g, i) => (
                <button
                  key={
                    g.destinations[0].property_id +
                    g.destinations[0].equipamento_id
                  }
                  className={s.destination}
                  aria-pressed={i === index}
                  onClick={() => {
                    setIndex(i);
                    setSource('');
                  }}>
                  <strong>{g.name}</strong>
                  {!questionStats(g.rows).valid && <b> · Incompleta</b>}
                  {g.destinations.slice(0, 3).map(c => (
                    <span key={c.property_id}>
                      {c.property_name}
                      <small>
                        {c.source === 'property'
                          ? 'Versión ' + c.version
                          : c.source === 'general'
                            ? 'General'
                            : 'Sin plantilla'}
                      </small>
                    </span>
                  ))}
                  {g.destinations.length > 3 && (
                    <small>
                      + {g.destinations.length - 3}{' '}
                      {g.destinations.length === 4 ? 'inmueble' : 'inmuebles'}
                    </small>
                  )}
                </button>
              ))}
            </aside>
          </div>
        )
      )}
    </div>
  );
}
