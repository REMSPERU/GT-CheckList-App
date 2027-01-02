'use client';

import { RequestStatus } from '@/components/ui/request-status';
import { Check, CloudCheck, LoaderCircle, RotateCw } from 'lucide-react';
import ui from './checklist-edit.module.css';
import { useEffect, useState } from 'react';
import { applicableWeightPercentages } from '@/utils/checklist-score';
import { questionLabel } from '@/lib/checklist-components';
import { ComponentPanels } from './checklist-component-picker';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { getSupabaseClient } from '@/lib/supabase-browser';
import type { AdminEquipmentDetailRow } from '@/types/admin';

import {
  loadChecklistTemplate,
  type AssetQuestion,
} from '@/services/admin/checklist-applicability.service';

export function AssetChecklistQuestions({
  equipment,
  components = [],
}: {
  components?: { id: string; typeId: string; label: string }[];
  equipment: AdminEquipmentDetailRow;
}) {
  const { user } = useAdminSession();
  const [opened, setOpened] = useState(false);
  if (
    user?.role !== 'SUPERADMIN' ||
    !equipment.id_property ||
    (!equipment.id_equipamento && !components.length)
  ) {
    return null;
  }

  const propertyId = equipment.id_property;
  return (
    <details
      onToggle={event => {
        if (event.currentTarget.open) setOpened(true);
      }}
      className="rounded-[22px] border border-slate-200 bg-white p-5 shadow-sm">
      <summary className="cursor-pointer font-semibold text-slate-800">
        Preguntas aplicables al activo
      </summary>
      {opened &&
        (components.length ? (
          <div className="mt-4">
            <ComponentPanels items={components}>
              {item => (
                <QuestionSettings
                  assetId={item.id}
                  typeId={item.typeId}
                  propertyId={propertyId}
                />
              )}
            </ComponentPanels>
          </div>
        ) : (
          equipment.id_equipamento && (
            <QuestionSettings
              detail={equipment.equipment_detail}
              assetId={equipment.id}
              propertyId={equipment.id_property}
              typeId={equipment.id_equipamento}
            />
          )
        ))}
    </details>
  );
}

function QuestionSettings({
  detail,
  assetId,
  propertyId,
  typeId,
}: {
  assetId: string;
  propertyId: string;
  typeId: string;
  detail?: unknown;
}) {
  const [questions, setQuestions] = useState<AssetQuestion[] | null>(null);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const db = getSupabaseClient();
    async function load() {
      const [asset, rows] = await Promise.all([
        db
          .from('equipos')
          .select('checklist_excluded_question_ids')
          .eq('id', assetId)
          .single(),
        loadChecklistTemplate(propertyId, typeId, undefined, detail),
      ]);
      if (asset.error) throw asset.error;
      if (active) {
        setQuestions(rows.questions);
        setExcluded(asset.data.checklist_excluded_question_ids);
      }
    }
    void load().catch(() => {
      if (active) setError('No se pudieron cargar las preguntas.');
    });
    return () => {
      active = false;
    };
  }, [assetId, propertyId, typeId, detail]);

  return (
    <div className="mt-4 space-y-3">
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {questions === null && !error && (
        <RequestStatus>Cargando preguntas…</RequestStatus>
      )}
      {questions?.length === 0 && (
        <p>Este activo aún no tiene preguntas asignadas.</p>
      )}
      {!!questions?.length && (
        <AssetQuestionOptions
          assetId={assetId}
          questions={questions}
          excluded={excluded}
          onSaved={setExcluded}
        />
      )}
    </div>
  );
}

export function AssetQuestionOptions({
  assetId,
  questions,
  excluded,
  onSaved,
}: {
  assetId: string;
  questions: AssetQuestion[];
  excluded: string[];
  onSaved: (ids: string[]) => void;
}) {
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>(
    'idle',
  );
  const [target, setTarget] = useState('');
  const saving = status === 'saving';
  useEffect(() => {
    if (status !== 'saved') return;
    const timer = window.setTimeout(() => setStatus('idle'), 3200);
    return () => window.clearTimeout(timer);
  }, [status]);

  const appliesTo = (id: string) =>
    saving && target === id ? excluded.includes(id) : !excluded.includes(id);
  const applicable = questions.filter(q => appliesTo(q.id));
  const percentages = applicableWeightPercentages(applicable);
  const base = applicableWeightPercentages(questions);
  async function toggle(questionId: string) {
    if (saving) return;
    setTarget(questionId);
    setStatus('saving');
    try {
      const result = await getSupabaseClient().rpc(
        'set_checklist_asset_question',
        {
          asset_id: assetId,
          question_id: questionId,
          applies: excluded.includes(questionId),
        },
      );
      if (result.error || !Array.isArray(result.data)) throw result.error;
      onSaved(result.data);
      setStatus('saved');
    } catch {
      setStatus('error');
    }
  }

  return (
    <fieldset className={ui.options}>
      <legend>
        <span>
          {applicable.length} de {questions.length} preguntas aplican
        </span>
        <small role="status" data-state={status}>
          {saving ? (
            <>
              <LoaderCircle size={15} aria-hidden />
              Guardando…
            </>
          ) : status === 'saved' ? (
            <>
              <Check size={16} strokeWidth={2.5} aria-hidden />
              Guardado
            </>
          ) : status === 'error' ? (
            'Sin guardar'
          ) : (
            <>
              <CloudCheck size={16} aria-hidden />
              Guardado automático
            </>
          )}
        </small>
      </legend>
      <div className={ui.optionHead}>
        <span>Pregunta</span>
        <span>Plantilla</span>
        <span>Ajustado</span>
        <span>Aplica</span>
      </div>
      {questions.map(question => {
        const on = appliesTo(question.id);
        const locked = on && applicable.length === 1;
        return (
          <div className={ui.rule} key={question.id} data-applies={on}>
            <span>{questionLabel(question.text)}</span>
            <span>
              {base.has(question.id) ? base.get(question.id) + ' %' : '—'}
            </span>
            <strong>
              {on
                ? percentages.has(question.id)
                  ? percentages.get(question.id) + ' %'
                  : '—'
                : 'No aplica'}
            </strong>
            <button
              type="button"
              role="switch"
              aria-label={questionLabel(question.text)}
              aria-checked={on}
              disabled={locked && !saving}
              aria-disabled={saving || locked}
              title={locked ? 'Debe quedar al menos una pregunta' : undefined}
              onClick={() => void toggle(question.id)}>
              <i aria-hidden="true" />
            </button>
            {status === 'error' && target === question.id && (
              <div role="alert" className={ui.retry}>
                No se pudo guardar el cambio.
                <button type="button" onClick={() => void toggle(question.id)}>
                  <RotateCw size={13} aria-hidden />
                  Reintentar
                </button>
              </div>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}
