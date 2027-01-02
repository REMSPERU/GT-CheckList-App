'use client';
import {
  projectChanges,
  stageChanges,
} from '@/modules/progress/domain/changes';

import { SelectField } from '@/components/ui/select-field';
import {
  progressStates,
  viewerOptions,
} from '@/components/admin/progress-options';
import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import type { ProgressProject } from '@/types/progress';
import { getProgressBreakdown } from '@/utils/progress';
export function ProgressProjectDetail({
  project,
  viewers,
  onSave,
  onStages,
  onDelete,
  onClose,
}: {
  project: ProgressProject;
  viewers: { id: string; display_name: string }[];
  onSave: (input: Partial<ProgressProject>) => Promise<void>;
  onStages: (stages: ProgressProject['stages']) => Promise<void>;
  onDelete: () => Promise<void>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(project);
  const [saved, setSaved] = useState(project);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false);
  const stages = [...(draft.stages ?? [])].sort(
    (a, b) => a.position - b.position,
  );
  const progress = getProgressBreakdown(stages, draft.current_progress);
  const technicalStages = stages.filter(
    stage => stage.stage_group === 'GESTION_TECNICA',
  );
  const administrationStages = stages.filter(
    stage => stage.stage_group === 'ADMINISTRACION',
  );
  const changes = projectChanges(saved, draft);
  const changedStages = stageChanges(project, stages);
  const hasChanges = Object.keys(changes).length > 0;
  async function save() {
    if (saving) return;
    setSaving(true);
    setError('');
    let detailsSaved = false;
    try {
      if (hasChanges) {
        await onSave(changes);
        setSaved(draft);
        detailsSaved = true;
      }
      if (changedStages.length) await onStages(changedStages);
      onClose();
    } catch {
      setError(
        detailsSaved
          ? 'Datos guardados. No se pudo confirmar el avance de las etapas. Vuelve a intentar.'
          : 'No se pudo confirmar el guardado. Revisa tu conexión e intenta de nuevo.',
      );
    } finally {
      setSaving(false);
    }
  }
  async function remove() {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await onDelete();
      onClose();
    } catch {
      setShowDeleteConfirmation(false);
      setError(
        'No se pudo confirmar la eliminación. Revisa el listado antes de intentarlo de nuevo.',
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/50 p-4">
      <fieldset
        disabled={saving}
        aria-busy={saving}
        className="min-w-0 max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl bg-white p-5 shadow-xl">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">
              Proyecto {draft.sequence_number}
            </p>
            <h2 className="text-xl font-bold text-slate-900">{draft.name}</h2>
          </div>
          <button
            className="text-2xl text-slate-400"
            onClick={onClose}
            aria-label="Cerrar">
            ×
          </button>
        </div>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="text-xs font-bold text-slate-500">
            Gerente
            <SelectField
              ariaLabel="Gerente"
              searchable
              value={draft.assigned_viewer_id ?? ''}
              options={viewerOptions(viewers, 'Sin asignar')}
              onChange={v =>
                setDraft({ ...draft, assigned_viewer_id: v || null })
              }
            />
          </label>
          <label className="text-xs font-bold text-slate-500">
            Estado
            <SelectField
              ariaLabel="Estado del proyecto"
              value={draft.current_status}
              options={progressStates}
              onChange={v =>
                setDraft({
                  ...draft,
                  current_status: v as ProgressProject['current_status'],
                })
              }
            />
          </label>
        </div>
        <label className="mt-4 block text-xs font-bold text-slate-500">
          Observaciones
          <textarea
            className="mt-1 min-h-20 w-full rounded-lg border border-slate-300 p-2.5 text-sm"
            value={draft.observations ?? ''}
            onChange={e => setDraft({ ...draft, observations: e.target.value })}
          />
        </label>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {[
            {
              title: 'Gestión técnica',
              stages: technicalStages,
              colorText: 'text-blue-700',
              colorCompleted: 'border-blue-200 bg-blue-50',
              percentage: progress.technical,
            },
            {
              title: 'Administración',
              stages: administrationStages,
              colorText: 'text-amber-700',
              colorCompleted: 'border-amber-200 bg-amber-50',
              percentage: progress.administration,
            },
          ].map(group => (
            <section
              className="rounded-xl border border-slate-200 p-3"
              key={group.title}>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-800">
                  {group.title}
                </h3>
                <span className={`text-sm font-extrabold ${group.colorText}`}>
                  {group.percentage}%
                </span>
              </div>
              <div className="space-y-2">
                {group.stages.map(stage => (
                  <label
                    key={stage.id}
                    className={`flex items-center gap-2 rounded-lg border p-3 text-sm ${stage.is_completed ? group.colorCompleted : 'border-slate-200'}`}>
                    <input
                      type="checkbox"
                      checked={stage.is_completed}
                      onChange={e =>
                        setDraft({
                          ...draft,
                          stages: stages.map(item =>
                            item.id === stage.id
                              ? { ...item, is_completed: e.target.checked }
                              : item,
                          ),
                        })
                      }
                    />
                    <span>
                      {stage.position}. {stage.stage_label}
                    </span>
                  </label>
                ))}
              </div>
            </section>
          ))}
        </div>
        <div className="mt-4 rounded-lg bg-slate-900 px-4 py-3 text-sm text-white">
          <span className="font-semibold">Avance final ponderado:</span>{' '}
          <strong>{progress.final}%</strong>
          <span className="ml-2 text-slate-300">
            (80% técnico + 20% administración)
          </span>
        </div>
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={saving}
            className="mr-auto inline-flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
            onClick={() => setShowDeleteConfirmation(true)}>
            <Trash2 size={15} />
            Eliminar proyecto
          </button>
          <button
            type="button"
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
            onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            disabled={saving || (!hasChanges && !changedStages.length)}
            className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
            onClick={() => void save()}>
            {saving ? 'Guardando...' : 'Guardar cambios'}
          </button>
        </div>
      </fieldset>
      <ConfirmationDialog
        open={showDeleteConfirmation}
        title="¿Eliminar proyecto?"
        description={
          <>
            Se eliminará definitivamente <strong>{draft.name}</strong>, junto
            con sus etapas e historial. Esta acción no se puede deshacer.
          </>
        }
        confirmLabel="Sí, eliminar proyecto"
        variant="danger"
        isLoading={saving}
        onConfirm={() => void remove()}
        onCancel={() => setShowDeleteConfirmation(false)}
      />
    </div>
  );
}
