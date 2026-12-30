import { formatUbicacion } from '@/lib/ubicacion';
import { useState } from 'react';
import { ChevronDown, Pencil } from 'lucide-react';
import { vrfKinds, vrfLabels, type VrfKind } from '@/lib/vrf-templates';
import { AssetQuestionOptions } from '@/components/admin/asset-checklist-questions';
import { FilterPicker } from '@/components/admin/operation-subcategory-picker';
import { Unit as UnitIcon } from './units';
import type { Sheet } from './inspection';
import c from './inspection.module.css';

export function UnitTemplates({
  sheet,
  edit,
  saved,
  busy,
}: {
  sheet: Sheet;
  edit: (kind: VrfKind) => void;
  saved: (id: string, ids: string[]) => void;
  busy: boolean;
}) {
  const [selected, select] = useState('');
  return (
    <div className={c.templates}>
      <div className={c.templateHeading}>
        <strong>Plantillas del inmueble</strong>
        <span>{sheet.building}</span>
      </div>
      {vrfKinds.map(kind => {
        const outside = kind === 'condensador';
        const units = sheet.members.filter(m => m.out === outside);
        const active = units.find(m => m.id === selected);
        const { questions, version } = sheet.templates[kind];
        const label = vrfLabels[kind];
        const count = units.filter(
          m => m.questions.length < questions.length,
        ).length;
        return (
          <div key={kind} className={c.templateRow}>
            <div className={c.templateName}>
              <UnitIcon outside={outside} />
              <div>
                <strong>{label}</strong>
                <small>
                  {questions.length
                    ? questions.length +
                      (questions.length === 1 ? ' pregunta' : ' preguntas')
                    : 'Sin preguntas'}
                  {version ? ' · Versión ' + version : ''}
                </small>
              </div>
            </div>
            <div className={c.templateActions}>
              {!!questions.length && !!units.length && (
                <button
                  type="button"
                  aria-expanded={!!active}
                  aria-label={'Excepciones de ' + label.toLowerCase()}
                  onClick={() =>
                    select(
                      active
                        ? ''
                        : units.find(m => m.questions.length < questions.length)
                            ?.id || units[0].id,
                    )
                  }>
                  Excepciones{count ? ' · ' + count : ''}{' '}
                  <ChevronDown size={14} />
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                aria-label={
                  (version ? 'Editar' : 'Crear') +
                  ' plantilla de ' +
                  label.toLowerCase()
                }
                onClick={() => edit(kind)}>
                <Pencil size={14} />
                {version ? 'Editar' : 'Crear'}
              </button>
            </div>
            {active && (
              <div className={c.assetRules}>
                <FilterPicker
                  label="Activo del sistema"
                  noun="activo"
                  allLabel="Elegir activo"
                  required
                  value={active.id}
                  options={units.map(m => ({
                    key: m.id,
                    name: m.code,
                    category: formatUbicacion(m.place),
                  }))}
                  onChange={select}
                />
                <AssetQuestionOptions
                  key={active.id}
                  assetId={active.id}
                  questions={questions}
                  excluded={questions
                    .filter(q => !active.questions.some(a => a.id === q.id))
                    .map(q => q.id)}
                  onSaved={ids => saved(active.id, ids)}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
