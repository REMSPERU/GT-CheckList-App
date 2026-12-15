'use client';

import { useEffect, useState } from 'react';
import { questionLabel } from '@/lib/checklist-components';
import { ComponentPanels } from './checklist-component-picker';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { getSupabaseClient } from '@/lib/supabase-browser';
import type { AdminEquipmentDetailRow } from '@/types/admin';

export interface AssetQuestion {
  id: string;
  text: string;
  weight: number | string | null;
}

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
              assetId={equipment.id}
              propertyId={equipment.id_property}
              typeId={equipment.id_equipamento}
            />
          )
        ))}
    </details>
  );
}

export async function loadAssetQuestions(propertyId: string, typeId: string) {
  const db = getSupabaseClient();
  const template = await db
    .from('current_checklist_property_templates')
    .select('questions')
    .eq('property_id', propertyId)
    .eq('equipamento_id', typeId)
    .maybeSingle<{ questions: AssetQuestion[] }>();
  if (template.error) throw template.error;
  if (template.data) return template.data.questions;
  const catalog = await db
    .from('preguntas_equipamento')
    .select('id, text:pregunta, weight:ponderado')
    .eq('equipamento_id', typeId)
    .eq('activa', true)
    .order('orden');
  if (catalog.error) throw catalog.error;
  return catalog.data ?? [];
}

function QuestionSettings({
  assetId,
  propertyId,
  typeId,
}: {
  assetId: string;
  propertyId: string;
  typeId: string;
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
        loadAssetQuestions(propertyId, typeId),
      ]);
      if (asset.error) throw asset.error;
      if (active) {
        setQuestions(rows);
        setExcluded(asset.data.checklist_excluded_question_ids);
      }
    }
    void load().catch(() => {
      if (active) setError('No se pudieron cargar las preguntas.');
    });
    return () => {
      active = false;
    };
  }, [assetId, propertyId, typeId]);

  return (
    <div className="mt-4 space-y-3">
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {questions === null && !error && <p>Cargando preguntas…</p>}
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
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const applicable = questions.filter(q => !excluded.includes(q.id));
  const possible = applicable.reduce(
    (sum, q) => sum + Number(q.weight || 0),
    0,
  );
  async function setApplies(questionId: string, applies: boolean) {
    setSaving(true);
    setError('');
    try {
      const result = await getSupabaseClient().rpc(
        'set_checklist_asset_question',
        {
          asset_id: assetId,
          question_id: questionId,
          applies,
        },
      );
      if (result.error) throw result.error;
      onSaved(result.data);
    } catch {
      setError('No se pudo guardar el cambio. Vuelve a intentarlo.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <fieldset disabled={saving} className="space-y-2">
        <legend className="mb-3 text-sm text-slate-600">
          Aplican {applicable.length} de {questions.length} preguntas. Los
          cambios se usan en los próximos checklists.
        </legend>
        {questions.map(question => (
          <label
            key={question.id}
            className="flex items-start gap-3 text-sm text-slate-800">
            <input
              type="checkbox"
              className="mt-0.5 accent-emerald-700"
              disabled={
                applicable.length === 1 && applicable[0].id === question.id
              }
              checked={!excluded.includes(question.id)}
              onChange={event =>
                void setApplies(question.id, event.target.checked)
              }
            />
            <span className="flex-1">{questionLabel(question.text)}</span>
            {possible > 0 && !excluded.includes(question.id) && (
              <span className="tabular-nums font-semibold text-emerald-800">
                {Number(
                  ((Number(question.weight || 0) * 100) / possible).toFixed(2),
                )}
                %
              </span>
            )}
          </label>
        ))}
      </fieldset>
    </>
  );
}
