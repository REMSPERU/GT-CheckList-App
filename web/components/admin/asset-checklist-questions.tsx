'use client';

import { useEffect, useState } from 'react';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { getSupabaseClient } from '@/lib/supabase-browser';
import type { AdminEquipmentDetailRow } from '@/types/admin';

interface Question {
  id: string;
  text: string;
}

export function AssetChecklistQuestions({
  equipment,
}: {
  equipment: AdminEquipmentDetailRow;
}) {
  const { user } = useAdminSession();
  const [opened, setOpened] = useState(false);
  if (
    user?.role !== 'SUPERADMIN' ||
    !equipment.id_property ||
    !equipment.id_equipamento
  ) {
    return null;
  }

  return (
    <details
      onToggle={event => {
        if (event.currentTarget.open) setOpened(true);
      }}
      className="rounded-[22px] border border-slate-200 bg-white p-5 shadow-sm">
      <summary className="cursor-pointer font-semibold text-slate-800">
        Preguntas aplicables al activo
      </summary>
      {opened && (
        <QuestionSettings
          assetId={equipment.id}
          propertyId={equipment.id_property}
          typeId={equipment.id_equipamento}
        />
      )}
    </details>
  );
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
  const [questions, setQuestions] = useState<Question[] | null>(null);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const db = getSupabaseClient();
    async function load() {
      const [asset, template] = await Promise.all([
        db
          .from('equipos')
          .select('checklist_excluded_question_ids')
          .eq('id', assetId)
          .single(),
        db
          .from('current_checklist_property_templates')
          .select('questions')
          .eq('property_id', propertyId)
          .eq('equipamento_id', typeId)
          .maybeSingle<{ questions: Question[] }>(),
      ]);
      if (asset.error) throw asset.error;
      if (template.error) throw template.error;
      let rows = template.data?.questions;
      if (!rows) {
        const catalog = await db
          .from('preguntas_equipamento')
          .select('id, text:pregunta')
          .eq('equipamento_id', typeId)
          .eq('activa', true)
          .order('orden');
        if (catalog.error) throw catalog.error;
        rows = catalog.data;
      }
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
      setExcluded(result.data);
    } catch {
      setError(
        'No se pudo guardar el cambio. Actualiza la ficha y vuelve a intentarlo.',
      );
    } finally {
      setSaving(false);
    }
  }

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
        <fieldset disabled={saving} className="space-y-2">
          <legend className="mb-3 text-sm text-slate-600">
            Marca las preguntas que aplican a este activo.
          </legend>
          {questions.map(question => (
            <label
              key={question.id}
              className="flex items-start gap-3 text-sm text-slate-800">
              <input
                type="checkbox"
                className="mt-0.5 accent-emerald-700"
                checked={!excluded.includes(question.id)}
                onChange={event =>
                  void setApplies(question.id, event.target.checked)
                }
              />
              {question.text}
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}
