import { RequestStatus } from '@/components/ui/request-status';
import type { VrfKind } from '@/lib/vrf-templates';
import { useEffect, useState } from 'react';
import { Check, History, Copy, ChevronDown, ChevronLeft } from 'lucide-react';
import { FilterPicker } from './operation-subcategory-picker';
import ui from './checklist-edit.module.css';
import { componentQuestion } from '@/lib/checklist-components';

import {
  PropertyChecklistPicker,
  type PropertyPickerProps,
} from './checklist-component-picker';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { listAdminChecklistQuestions } from '@/services/admin/checklist.service';

import {
  type QuestionDraft,
  questionDrafts,
  makeQuestionDraft,
  questionStats,
  weightedQuestions,
  QuestionEditor,
  AddQuestion,
} from './weighted-question-editor';
import { TemplateHistory } from './template-history';
interface PublishedTemplate {
  version: number;
  questions: { id: string; text: string; weight: number }[];
}

interface LibraryTemplate {
  questions: PublishedTemplate['questions'];
  source_key: string;
  edition: string;
  title: string;
}

interface TemplateDraft {
  previousVersion?: number;
  inherited?: boolean;
  version: number;
  canSave: boolean;
  questions: QuestionDraft[];
}

export function ChecklistPropertyTemplateEditor({
  propertyId,
  propertyLabel,
  equipmentTypes,
  assets,
}: PropertyPickerProps & {
  propertyId: string;
  propertyLabel: string;
}) {
  const { user } = useAdminSession();

  if (user?.role !== 'SUPERADMIN') return null;

  return (
    <section className="grid gap-3 rounded-2xl border border-emerald-900/15 bg-emerald-50/50 p-4">
      <h2 className="m-0 text-base font-bold text-slate-900">
        Plantillas del inmueble
      </h2>
      <PropertyChecklistPicker
        key={propertyId}
        assets={assets}
        equipmentTypes={equipmentTypes}>
        {target => (
          <TemplateForm
            propertyId={propertyId}
            propertyLabel={propertyLabel}
            equipamentoId={target.id}
          />
        )}
      </PropertyChecklistPicker>
    </section>
  );
}

export function TemplateForm({
  propertyId,
  onPublished,
  title,
  onClose,
  propertyLabel,
  equipamentoId,
  vrfKind,
  vrfTemplate,
}: {
  vrfTemplate?: PublishedTemplate;
  vrfKind?: VrfKind;
  propertyId: string;
  propertyLabel: string;
  equipamentoId: string;
  onPublished?: () => void;
  title?: string;
  onClose?: () => void;
}) {
  const [confirm, setConfirm] = useState<'close' | 'copy' | null>(null);
  const [history, showHistory] = useState(false);
  const [baseline, setBaseline] = useState<QuestionDraft[]>([]);
  const [draft, setDraft] = useState<TemplateDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [attempt, retry] = useState(0);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [sources, setSources] = useState<LibraryTemplate[]>([]);
  const [showSource, toggleSource] = useState(false);
  const [sourceKey, setSourceKey] = useState('');
  const [sourceError, setSourceError] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      const { data, error } = await getSupabaseClient()
        .from('checklist_template_library')
        .select('source_key, edition, title, questions')
        .order('edition', { ascending: false })
        .order('source_key');
      if (active) {
        setSources((data ?? []) as LibraryTemplate[]);
        setSourceError(Boolean(error));
      }
    })().catch(() => {
      if (active) setSourceError(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const supabase = getSupabaseClient();

    void (async () => {
      try {
        if (vrfKind) {
          if (!vrfTemplate) throw new Error('Plantilla no disponible');
          const questions = vrfTemplate.questions.length
            ? questionDrafts(vrfTemplate.questions)
            : [makeQuestionDraft()];
          setBaseline(questions);
          setDraft({
            version: vrfTemplate.version,
            questions,
            canSave: true,
            inherited: !vrfTemplate.version && !!vrfTemplate.questions.length,
          });
          return;
        }
        const { data, error } = await supabase
          .from('current_checklist_property_templates')
          .select('version, questions')
          .eq('property_id', propertyId)
          .eq('equipamento_id', equipamentoId)
          .maybeSingle<PublishedTemplate>();
        const schemaUnavailable =
          error?.code === 'PGRST205' || error?.code === '42P01';
        if (error && !schemaUnavailable) throw error;
        if (!active) return;

        if (data) {
          const questions = questionDrafts(data.questions);
          setBaseline(questions);
          setDraft({
            version: data.version,
            canSave: true,
            questions,
          });
          return;
        }

        const previous = schemaUnavailable
          ? null
          : await supabase
              .from('checklist_property_templates')
              .select('version')
              .eq('property_id', propertyId)
              .eq('equipamento_id', equipamentoId)
              .order('version', { ascending: false })
              .limit(1)
              .maybeSingle();
        if (previous?.error) throw previous.error;
        const inherited = await listAdminChecklistQuestions(
          supabase,
          equipamentoId,
        );
        if (active) {
          const questions = inherited
            .filter(question => question.activa)
            .map(question => ({
              id: question.id,
              text: question.pregunta,
              percent: String(question.ponderado ?? ''),
            }));
          if (!questions.length) questions.push(makeQuestionDraft());
          setBaseline(questions);
          setDraft({
            version: 0,
            previousVersion: previous?.data?.version ?? 0,
            inherited: inherited.some(q => q.activa),
            canSave: !schemaUnavailable,
            questions,
          });
        }
      } catch {
        if (active) setError('No se pudo cargar la versión del checklist.');
      }
    })();

    return () => {
      active = false;
    };
  }, [propertyId, equipamentoId, vrfKind, vrfTemplate, attempt]);

  if (!draft) {
    return (
      <div className="flex items-center gap-3 p-5 text-sm">
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Volver">
            <ChevronLeft size={18} />
          </button>
        )}
        {error ? (
          <>
            <span role="alert">{error}</span>
            <button
              type="button"
              className="rounded-lg border px-3 py-2"
              onClick={() => {
                setError('');
                retry(n => n + 1);
              }}>
              Reintentar
            </button>
          </>
        ) : (
          <RequestStatus>Cargando preguntas…</RequestStatus>
        )}
      </div>
    );
  }

  const {
    totalUnits,
    valid: canPublish,
    weights,
  } = questionStats(draft.questions);
  const dirty =
    JSON.stringify(weightedQuestions(draft.questions)) !==
    JSON.stringify(weightedQuestions(baseline));
  const changed = !draft.version || dirty;
  function change(questions: QuestionDraft[]) {
    setConfirm(null);
    setDraft(current => current && { ...current, questions });
    setError('');
    setSuccess('');
  }
  async function publish() {
    if (confirm || !draft?.canSave || !changed || !canPublish || saving) return;

    setSaving(true);
    setError('');
    setSuccess('');
    const version = (draft.version || draft.previousVersion || 0) + 1;
    try {
      const { error } = vrfKind
        ? await getSupabaseClient().rpc('publish_vrf_template', {
            p: propertyId,
            k: vrfKind,
            expected: draft.version,
            items: weightedQuestions(draft.questions),
          })
        : await getSupabaseClient()
            .from('checklist_property_templates')
            .insert({
              property_id: propertyId,
              equipamento_id: equipamentoId,
              version,
              questions: weightedQuestions(draft.questions),
            });
      if (error?.code === 'P0015') {
        setError(error.message);
        return;
      }
      if (error?.code === '23505') {
        setError(
          'Ya se publicó esa versión. Vuelve a seleccionar el tipo de activo para cargar la última versión.',
        );
        return;
      }
      if (error) throw error;

      setBaseline(draft.questions);
      setDraft({ ...draft, version });
      onPublished?.();
      setSuccess(`Versión ${version} publicada`);
    } catch {
      setError('No se pudo publicar la versión del checklist.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className={ui.form}
      onSubmit={event => {
        event.preventDefault();
        if (!history) void publish();
      }}>
      <div className={ui.meta}>
        <div className={ui.heading}>
          {onClose && (
            <button
              className={ui.back}
              type="button"
              aria-label={
                history
                  ? 'Cerrar historial'
                  : vrfKind
                    ? 'Volver a plantillas'
                    : 'Volver a categorías'
              }
              disabled={saving}
              onClick={() => {
                if (history) showHistory(false);
                else if (dirty) setConfirm('close');
                else onClose();
              }}>
              <ChevronLeft size={19} />
            </button>
          )}
          <div>
            {title && <h2>{title}</h2>}
            <span>
              {propertyLabel} ·{' '}
              {draft.version
                ? 'Versión ' + draft.version
                : draft.inherited
                  ? 'Basada en la plantilla general'
                  : 'Nueva plantilla'}
            </span>
          </div>
        </div>
        <div className={ui.tools}>
          {draft.version > 0 && (
            <button
              type="button"
              disabled={saving}
              aria-expanded={history}
              onClick={() => {
                setConfirm(null);
                showHistory(!history);
                toggleSource(false);
              }}>
              <History size={15} />
              {history ? 'Volver al editor' : 'Historial de versiones'}
            </button>
          )}
          {!history && sources.length > 0 && (
            <button
              type="button"
              aria-expanded={showSource}
              disabled={saving}
              onClick={() => {
                setConfirm(null);
                showHistory(false);
                toggleSource(!showSource);
              }}>
              <Copy size={14} />
              Usar otra plantilla <ChevronDown size={14} />
            </button>
          )}
        </div>
      </div>
      {confirm === 'close' && (
        <div className={ui.confirm} role="alert">
          ¿Descartar los cambios sin publicar?
          <button type="button" onClick={() => setConfirm(null)}>
            Seguir editando
          </button>
          <button type="button" onClick={onClose}>
            Descartar
          </button>
        </div>
      )}
      {history && (
        <TemplateHistory
          vrfKind={vrfKind}
          propertyId={propertyId}
          typeId={equipamentoId}
          current={draft.version}
          dirty={dirty}
          restore={rows => {
            change(questionDrafts(rows));
            showHistory(false);
          }}
        />
      )}
      {!history && (
        <>
          <div className={ui.scroll}>
            {sourceError && (
              <p role="alert">
                No se pudieron cargar las plantillas disponibles.
              </p>
            )}
            {showSource && sources.length > 0 && (
              <div className={ui.reference}>
                <FilterPicker
                  required
                  className={ui.source}
                  value={sourceKey}
                  label="Plantilla de referencia"
                  noun="plantilla"
                  allLabel="Buscar plantilla de referencia"
                  options={sources.map(source => ({
                    key: source.source_key + source.edition,
                    name: source.title + ' · ' + source.edition,
                  }))}
                  onChange={key => {
                    setConfirm(null);
                    setSourceKey(key);
                  }}
                />
                <button
                  type="button"
                  disabled={saving || !sourceKey}
                  className="min-h-10 rounded-lg px-3 font-semibold text-emerald-800 disabled:opacity-50"
                  onClick={() => {
                    if (dirty && confirm !== 'copy') {
                      setConfirm('copy');
                      return;
                    }
                    const source = sources.find(
                      item => item.source_key + item.edition === sourceKey,
                    );
                    if (!source) return;
                    const idsByText = new Map(
                      draft.questions.map(q => [q.text.trim(), q.id]),
                    );
                    change(
                      source.questions.map(q => ({
                        id: idsByText.get(q.text.trim()) ?? q.id,
                        text: q.text,
                        percent: String(Number((q.weight * 100).toFixed(2))),
                      })),
                    );
                    toggleSource(false);
                  }}>
                  {confirm === 'copy'
                    ? 'Reemplazar borrador'
                    : 'Cargar preguntas'}
                </button>
                {confirm === 'copy' && (
                  <div className={ui.confirm} role="alert">
                    Se perderán los cambios sin publicar.
                    <button type="button" onClick={() => setConfirm(null)}>
                      Cancelar
                    </button>
                  </div>
                )}
              </div>
            )}
            <QuestionEditor
              rows={draft.questions}
              saving={saving}
              change={change}
            />
          </div>
          <div className={ui.bottom}>
            {!draft.canSave ? (
              <p role="status" className="m-0 text-sm text-slate-700">
                La publicación de plantillas no está disponible.
              </p>
            ) : null}
            {!canPublish && draft.canSave ? (
              <p className="m-0 text-sm text-slate-700">
                {draft.questions.some(
                  q => !componentQuestion(q.text).text.trim(),
                )
                  ? 'Hay preguntas sin texto.'
                  : weights.some(w => !w)
                    ? 'Revisa los pesos de las preguntas.'
                    : totalUnits < 10000
                      ? 'Falta asignar ' + (10000 - totalUnits) / 100 + ' %.'
                      : 'El total excede el 100 %.'}
              </p>
            ) : null}
            {error ? (
              <p role="alert" className="m-0 text-sm text-red-800">
                {error}
              </p>
            ) : null}
            <div className={ui.actions}>
              {success ? (
                <span role="status" className={ui.saved}>
                  <Check size={15} aria-hidden />
                  {success}
                </span>
              ) : null}
              <AddQuestion
                rows={draft.questions}
                saving={saving}
                change={change}
              />
              {dirty && (
                <span className={ui.pending}>Cambios sin publicar</span>
              )}
              <strong data-valid={totalUnits === 10000} aria-live="polite">
                Total {totalUnits / 100} %
              </strong>
              <button
                type="submit"
                className="min-h-10 rounded-lg bg-emerald-800 px-3 text-sm font-semibold text-white disabled:opacity-50"
                disabled={
                  !!confirm ||
                  saving ||
                  !changed ||
                  !canPublish ||
                  !draft.canSave
                }>
                {saving
                  ? 'Publicando…'
                  : draft.version
                    ? 'Publicar versión ' + (draft.version + 1)
                    : 'Publicar en este inmueble'}
              </button>
            </div>
          </div>
        </>
      )}
    </form>
  );
}
