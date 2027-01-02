'use client';

import { RequestStatus } from '@/components/ui/request-status';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, Minus, Plus, X } from 'lucide-react';
import type { useAdminChecklist } from '@/hooks/admin/use-admin-checklist';
import {
  propertyChecklistGroups,
  type ChecklistAsset,
} from '@/lib/checklist-components';
import { limaDay } from '@/lib/checklist-period';
import {
  ScheduleDateFields,
  ScheduleFrequencyField,
  ScheduleTimeFields,
  ScheduleWorkDaysField,
} from './schedule-rule-fields';
import { FilterPicker } from './operation-subcategory-picker';
import { systemCode, type VrfSystem } from './vrf-schedules';
import s from './schedule-rule-editor.module.css';

interface EditorProps {
  checklist: ReturnType<typeof useAdminChecklist>;
  assets: ChecklistAsset[];
  systems?: VrfSystem[] | null;
  onClose: () => void;
}

function selectedType() {
  return new URLSearchParams(window.location.search).get('schedEqType') ?? '';
}

function ScopePreview({ items }: { items: ChecklistAsset[] }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <details
      className={s.preview}
      onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary>
        {items.length.toLocaleString('es-PE')}{' '}
        {items.length === 1 ? 'activo' : 'activos'}{' '}
        <ChevronDown size={15} aria-hidden />
      </summary>
      {expanded && (
        <ul>
          {items.map(item => (
            <li key={item.id}>{item.codigo || 'Sin código'}</li>
          ))}
        </ul>
      )}
    </details>
  );
}

export function ScheduleRuleEditor({
  checklist: c,
  assets,
  systems,
  onClose,
}: EditorProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [submitted, setSubmitted] = useState(false);
  const title = useId();
  const id = c.selectedScheduleEquipmentType;
  const vrf =
    !!id && c.equipmentTypes.some(t => t.id === id && t.abreviatura === 'VRF');
  const programmable = systems?.filter(system => system.lead) ?? [];
  const unit = vrf ? 'sistema' : 'activo';
  const scope = c.scheduleScope;
  const ready = scope?.rule.status === 'ready';
  const busy = c.savingSchedule;
  // El selector del listado cambia la URL antes de montar este diálogo.
  // Al editar, el destino de la regla debe permanecer fijo.
  const [source] = useState(() => ({
    property: c.selectedScheduleProperty,
    type: typeof window === 'undefined' ? id : selectedType(),
  }));
  const editing = !!source.type;
  const rules = useMemo(
    () =>
      new Map(
        c.schedules
          .filter(rule => rule.property_id === c.selectedScheduleProperty)
          .map(rule => [rule.equipamento_id, rule]),
      ),
    [c.schedules, c.selectedScheduleProperty],
  );
  const existing = rules.get(id);
  const rule = c.selectedSchedule;
  const conflict =
    source.property !== c.selectedScheduleProperty ||
    (editing
      ? source.type !== id ||
        (ready &&
          (!rule ||
            rule.id !== existing?.id ||
            rule.property_id !== source.property ||
            rule.equipamento_id !== source.type))
      : !!existing || !!rule);
  // El inventario completo excluye bajas y conserva el código físico de cada subcomponente.
  const { groups, group, target, items, ambiguous } = useMemo(() => {
    const groups = propertyChecklistGroups(assets, c.equipmentTypes);
    const matching = groups.filter(item => item.targets.some(t => t.id === id));
    const group = matching[0];
    const target = group?.targets.find(item => item.id === id);
    const byId = new Map(assets.map(a => [a.id, a]));
    const items = target
      ? assets
          .filter(a => target.assets.has(a.id))
          .map(a =>
            a.checklist_parent_id ? (byId.get(a.checklist_parent_id) ?? a) : a,
          )
          .sort((a, b) =>
            (a.codigo ?? '').localeCompare(b.codigo ?? '', 'es', {
              numeric: true,
            }),
          )
      : [];
    return { groups, group, target, items, ambiguous: matching.length > 1 };
  }, [assets, c.equipmentTypes, id]);
  const available = groups.filter(g => g.targets.some(t => !rules.has(t.id)));
  const loaded = !!c.equipmentTypes.length;
  const legacy = loaded && !!id && !group;
  const noTargets = loaded && !editing && !id && !available.length;
  const readOnly = legacy || ambiguous || conflict || noTargets;
  const locked = busy || readOnly || !ready;
  const showPart = !!group && (group.targets.length > 1 || group.value !== id);
  const count = Number(c.scheduleOccurrencesPerDay);
  const today = limaDay();
  const validation =
    !Number.isInteger(count) || count < 1 || count > 24
      ? 'Indica entre 1 y 24 veces por ' + unit + '.'
      : !c.scheduleWindowStart ||
          !c.scheduleWindowEnd ||
          c.scheduleWindowStart >= c.scheduleWindowEnd
        ? 'La hora final debe ser posterior a la inicial.'
        : c.scheduleEndDate &&
            (c.scheduleStartDate || today) > c.scheduleEndDate
          ? 'La fecha final no puede ser anterior al inicio.'
          : '';
  const blocked =
    locked ||
    (vrf && !programmable.length) ||
    !c.selectedScheduleProperty ||
    !group ||
    !items.length ||
    c.loadingScheduleEquipments ||
    !c.scheduleEquipments.length;
  const template =
    scope?.template.status === 'ready' ? scope.template.value : null;
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  useEffect(() => {
    if (submitted && !busy && c.successMessage && !c.errorMessage) onClose();
  }, [submitted, busy, c.successMessage, c.errorMessage, onClose]);
  function select(value: string) {
    if (busy || editing || rules.has(value)) return;
    setSubmitted(false);
    if (value) c.setSelectedScheduleEquipmentType(value);
    else c.handleCreateScheduleDraft();
  }
  function close() {
    if (!busy) onClose();
  }
  return (
    <dialog
      ref={ref}
      className={s.dialog}
      aria-labelledby={title}
      onCancel={e => {
        e.preventDefault();
        close();
      }}
      onClick={e => {
        if (e.target === e.currentTarget) close();
      }}>
      <form
        onSubmit={event => {
          event.preventDefault();
          if (blocked || validation || selectedType() !== id) return;
          setSubmitted(true);
          void c.handleSaveSchedule();
        }}>
        <header>
          <h2 id={title}>
            {readOnly && editing
              ? 'Programación'
              : editing
                ? 'Editar programación'
                : 'Nueva programación'}
          </h2>
          <button
            type="button"
            onClick={close}
            aria-label="Cerrar programación"
            disabled={busy}>
            <X size={19} aria-hidden />
          </button>
        </header>
        <div className={s.body}>
          {!noTargets && (
            <div className={s.scope}>
              <div
                className={s.field}
                onKeyDown={event => {
                  if (
                    event.key === 'Escape' &&
                    event.target instanceof HTMLInputElement &&
                    event.target.getAttribute('aria-expanded') === 'true'
                  ) {
                    event.preventDefault();
                  }
                }}>
                <span>Tipo de activo</span>
                {editing || busy ? (
                  <strong>
                    {group?.label ||
                      existing?.equipmentName ||
                      c.equipmentTypes.find(t => t.id === id)?.nombre ||
                      (loaded ? 'Tipo no disponible' : <RequestStatus>Cargando…</RequestStatus>)}
                    {showPart && target && <b> · {target.label}</b>}
                  </strong>
                ) : (
                  <FilterPicker
                    className={s.picker}
                    value={group?.value ?? ''}
                    label="Tipo de activo"
                    noun="tipo de activo"
                    allLabel="Selecciona un tipo"
                    options={available.map(t => ({
                      key: t.value,
                      name: t.label,
                    }))}
                    onChange={value =>
                      select(
                        available
                          .find(g => g.value === value)
                          ?.targets.find(t => !rules.has(t.id))?.id ?? '',
                      )
                    }
                  />
                )}
              </div>
              {!editing && !busy && group && showPart && (
                <div
                  className={s.components}
                  role="group"
                  aria-label="Subcomponentes">
                  {group.targets.map(t => (
                    <button
                      key={t.id}
                      type="button"
                      disabled={rules.has(t.id)}
                      aria-pressed={id === t.id}
                      onClick={() => select(t.id)}>
                      {t.label}
                      {rules.has(t.id) && <small> · Ya programado</small>}
                    </button>
                  ))}
                </div>
              )}
              {vrf ? (
                programmable.length ? (
                  <details className={s.preview}>
                    <summary>
                      {programmable.length}{' '}
                      {programmable.length === 1 ? 'sistema' : 'sistemas'}{' '}
                      <ChevronDown size={15} />
                    </summary>
                    <ul>
                      {programmable.map(system => (
                        <li key={system.num}>{systemCode(system)}</li>
                      ))}
                    </ul>
                  </details>
                ) : (
                  <p className={s.warning}>
                    {systems === null
                      ? 'No se pudieron verificar los sistemas.'
                      : !systems
                        ? <RequestStatus>Cargando sistemas…</RequestStatus>
                        : 'Falta completar al menos un sistema.'}
                  </p>
                )
              ) : (
                !ambiguous &&
                !!items.length && <ScopePreview key={id} items={items} />
              )}
            </div>
          )}
          {ambiguous && (
            <p className={s.warning}>
              Este tipo se usa en varios grupos de activos. Solo consulta.
            </p>
          )}
          {loaded && conflict && !busy && !legacy && (
            <p role="alert" className={s.warning}>
              {editing
                ? 'La programación cambió. Vuelve a abrirla desde el listado.'
                : 'Este tipo ya tiene una programación. Ábrela desde el listado para editarla.'}
            </p>
          )}
          {legacy && (
            <p className={s.warning}>
              Esta programación no tiene activos aplicables en el inventario
              actual.
            </p>
          )}
          {noTargets && (
            <p className={s.warning}>
              {groups.length
                ? 'Todos los tipos de activo ya tienen programación.'
                : 'No hay activos disponibles.'}
            </p>
          )}
          {scope?.rule.status === 'loading' && (
            <RequestStatus>Consultando programación…</RequestStatus>
          )}
          {(scope?.rule.status === 'error' ||
            scope?.template.status === 'error') && (
            <p role="alert" className={s.warning}>
              {scope.rule.status === 'error'
                ? 'No se pudo verificar la programación.'
                : 'No se pudo verificar la plantilla.'}
              <button
                type="button"
                onClick={c.retryScheduleScope}
                disabled={busy}>
                Reintentar
              </button>
            </p>
          )}
          {!vrf && ready && !legacy && template?.kind === 'missing' && (
            <p className={s.warning}>
              No hay preguntas activas para este tipo de activo.
            </p>
          )}
          {ready &&
            !legacy &&
            !c.loadingScheduleEquipments &&
            !c.scheduleEquipments.length && (
              <p className={s.warning}>
                No se pudieron confirmar los activos de esta programación.
              </p>
            )}
          {!noTargets && (
            <fieldset
              className={s.settings}
              aria-hidden={!!id && !ready}
              aria-busy={scope?.rule.status === 'loading'}
              disabled={locked}>
              <ScheduleFrequencyField
                value={c.scheduleFrequency}
                onChange={c.setScheduleFrequency}
                disabled={locked}
              />
              <div className={s.timing}>
                <ScheduleTimeFields
                  start={c.scheduleWindowStart}
                  end={c.scheduleWindowEnd}
                  onStartChange={c.setScheduleWindowStart}
                  onEndChange={c.setScheduleWindowEnd}
                  disabled={locked}
                />
                <div className={s.repeat}>
                  <span>Veces por {unit}</span>
                  <div>
                    <button
                      type="button"
                      aria-label={'Disminuir veces por ' + unit}
                      disabled={count <= 1}
                      onClick={() =>
                        c.setScheduleOccurrencesPerDay(
                          String(Math.min(count - 1, 24)),
                        )
                      }>
                      <Minus size={15} aria-hidden />
                    </button>
                    <input
                      type="number"
                      aria-label={'Veces por ' + unit}
                      min={1}
                      max={24}
                      required
                      value={c.scheduleOccurrencesPerDay}
                      onChange={e =>
                        c.setScheduleOccurrencesPerDay(e.target.value)
                      }
                    />
                    <button
                      type="button"
                      aria-label={'Aumentar veces por ' + unit}
                      disabled={count >= 24}
                      onClick={() =>
                        c.setScheduleOccurrencesPerDay(
                          String(Math.max(count + 1, 1)),
                        )
                      }>
                      <Plus size={15} aria-hidden />
                    </button>
                  </div>
                </div>
              </div>
              <ScheduleWorkDaysField
                value={c.scheduleWorkDays}
                onChange={c.setScheduleWorkDays}
                disabled={locked}
              />
              <ScheduleDateFields
                start={c.scheduleStartDate || today}
                end={c.scheduleEndDate}
                onStartChange={c.setScheduleStartDate}
                onEndChange={c.setScheduleEndDate}
                disabled={locked}
              />
            </fieldset>
          )}
          {submitted && c.errorMessage ? (
            <p role="alert" className={s.warning}>
              {c.errorMessage}
            </p>
          ) : (
            ready &&
            validation &&
            !readOnly && (
              <p className={s.warning} role="alert">
                {validation}
              </p>
            )
          )}
        </div>
        <footer>
          {!noTargets && (
            <button
              className={s.switch}
              type="button"
              role="switch"
              disabled={locked}
              aria-label="Programación activa"
              aria-checked={c.scheduleIsActive}
              onClick={() => c.setScheduleIsActive(!c.scheduleIsActive)}>
              <span aria-hidden />
              {c.scheduleIsActive ? 'Activa' : 'Pausada'}
            </button>
          )}
          <button type="button" onClick={close} disabled={busy}>
            {readOnly ? 'Cerrar' : 'Cancelar'}
          </button>
          {!readOnly && (
            <button type="submit" disabled={blocked || !!validation}>
              {busy
                ? 'Guardando…'
                : editing
                  ? 'Guardar cambios'
                  : 'Crear programación'}
            </button>
          )}
        </footer>
      </form>
    </dialog>
  );
}
