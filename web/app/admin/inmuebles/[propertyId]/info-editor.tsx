'use client';
import { EditorActions } from '@/components/ui/editor-actions';
import { LocationFields } from './location-fields';
import { FilterPicker } from '@/components/ui/filter-picker';
import { fetchWithAuth } from '@/services/auth/auth.service';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { Mutation } from '@/app/api/admin/property-info/directory';
import { AdminModal } from '@/components/ui/admin-modal';
import { Button } from '@/components/ui/button';
import { SelectField } from '@/components/ui/select-field';
import {
  SearchableMultiSelectField,
  type MultiSelectOption,
} from '@/components/ui/searchable-multi-select-field';
import {
  groups,
  propertyInfoSchema,
  type PropertyInfo,
} from '@/app/api/admin/property-info/schema';
import s from './property-information.module.css';
const titles = {
  building: 'Características',
  operation: 'Operación',
  location: 'Ubicación',
  areas: 'Superficies',
  note: 'Supervisión',
  person: 'Contacto',
  section: 'Sección',
};
export type Target = { kind: keyof typeof titles; index?: number };
const iso = (date: string | null) => date?.split('/').reverse().join('-') ?? '';
const asDate = (date: string) =>
  date ? date.split('-').reverse().join('/') : null;
type Props = {
  visitRadius: number | null;
  target: Target;
  info: PropertyInfo;
  options: MultiSelectOption[];
  close: () => void;
  save: (data: PropertyInfo, change?: Mutation) => Promise<void>;
};
export function InfoEditor({
  visitRadius,
  target,
  info,
  options,
  close,
  save,
}: Props) {
  const { kind, index } = target;
  const existing = index !== undefined;
  const person = kind === 'person' && existing ? info.people[index] : undefined;
  const section =
    kind === 'section' && existing ? info.sections[index] : undefined;
  const [group, setGroup] = useState<(typeof groups)[number]>(
    person?.group ?? groups[0],
  );
  const [shared, setShared] = useState(person?.shared?.map(x => x.id) ?? []);
  const removed =
    person?.shared?.filter(item => !shared.includes(item.id)) ?? [];
  const [choices, setChoices] = useState<Record<string, string[]>>({});
  useEffect(() => {
    if (kind === 'section' || kind === 'note' || kind === 'areas') return;
    const controller = new AbortController();
    fetchWithAuth('/api/admin/property-info?suggestions=1', {
      signal: controller.signal,
    })
      .then(r => (r.ok ? r.json() : {}))
      .then(data => {
        if (!controller.signal.aborted) setChoices(data);
      })
      .catch(() => {
        /* Manual entry remains available offline. */
      });
    return () => controller.abort();
  }, [kind]);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [services, setServices] = useState(() =>
    info.services.length ? info.services : [''],
  );
  const initial =
    kind === 'section'
      ? (section?.fields ?? [{ label: '', value: '' }])
      : kind === 'person'
        ? person?.fields
        : info.additional[kind];
  const [fields, setFields] = useState(
    (initial ?? []).map((f, i) => ({
      ...f,
      id: i,
    })),
  );
  const counter = useRef(fields.length);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const title =
    kind === 'person'
      ? existing
        ? 'Editar contacto'
        : 'Nuevo contacto'
      : kind === 'section'
        ? existing
          ? 'Editar sección'
          : 'Nueva sección'
        : titles[kind];
  function picker(
    key: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    required = false,
  ) {
    const options = Array.from(
      new Set([...(choices[key] ?? []), value].filter(Boolean)),
    ).map(name => ({ name, key: name }));
    return (
      <FilterPicker
        label={label}
        allLabel="Elegir o escribir"
        noun={label.toLowerCase()}
        showArrow
        allowCustom
        required
        mandatory={required}
        clearable
        maxLength={['role', 'services'].includes(key) ? 160 : 250}
        options={options}
        value={value}
        onChange={onChange}
      />
    );
  }
  function input(
    key: string,
    label: string,
    value?: number | string | null,
    type = 'text',
    required = false,
    wide = false,
  ) {
    if (
      [
        'category',
        'classification',
        'leed',
        'owner',
        'company',
        'district',
        'role',
        'zone',
      ].includes(key)
    ) {
      const current = draft[key] ?? String(value ?? '');
      return (
        <div key={key} className={wide ? s.wide : undefined}>
          {label}
          {required && <span className="text-red-600"> *</span>}
          {picker(
            key,
            label,
            current,
            v => setDraft(prev => ({ ...prev, [key]: v })),
            required,
          )}
          <input type="hidden" name={key} value={current} />
        </div>
      );
    }
    return (
      <label key={key} className={wide ? s.wide : undefined}>
        {label}
        {required && <span className="text-red-600"> *</span>}
        <input
          name={key}
          required={required}
          type={type}
          defaultValue={value ?? ''}
          maxLength={key === 'note' ? 1000 : key === 'direct' ? 400 : 250}
          min={
            type === 'number' && !['lat', 'lon'].includes(key) ? 0 : undefined
          }
          step={
            type === 'number'
              ? ['sap', 'quadrant'].includes(key)
                ? 1
                : 'any'
              : undefined
          }
        />
      </label>
    );
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (lock.current) return;
    setError('');
    const values = new FormData(e.currentTarget);
    const str = (key: string) => String(values.get(key) ?? '').trim();
    const num = (key: string) => (str(key) === '' ? null : Number(str(key)));
    const next = structuredClone(info);
    const extras = fields.map(({ label, value }) => ({ label, value }));
    if (kind !== 'section' && kind !== 'person') next.additional[kind] = extras;
    if (confirm && existing) {
      if (kind === 'person') next.people.splice(index, 1);
      if (kind === 'section') next.sections.splice(index, 1);
    } else
      switch (kind) {
        case 'building':
          for (const key of [
            'category',
            'classification',
            'leed',
            'owner',
          ] as const)
            next[key] = str(key) || null;
          break;
        case 'operation':
          next.company = str('company') || null;
          next.sap = num('sap');
          next.zone = str('zone') || null;
          next.quadrant = num('quadrant');
          next.services = services.map(v => v.trim()).filter(Boolean);
          if (
            new Set(next.services.map(v => v.toLowerCase())).size !==
            next.services.length
          )
            return setError('Hay servicios repetidos.');
          next.start = asDate(str('start'));
          next.end =
            asDate(str('end')) ||
            (info.end === 'Por validar' && !values.has('clearInvalid')
              ? 'Por validar'
              : null);
          break;
        case 'areas':
          next.areas = [num('built'), num('occupied'), num('common')];
          break;
        case 'location': {
          const x = num('lon'),
            y = num('lat');
          if ((x === null) !== (y === null))
            return setError('Completa ambas coordenadas o borra las dos.');
          next.coords = x !== null && y !== null ? [x, y] : null;
          if (visitRadius && !next.coords)
            return setError('Indica un punto para verificar las visitas.');
          next.district = str('district') || null;
          break;
        }
        case 'note':
          next.note = str('note');
          break;
        case 'person': {
          const entry = {
            fields: extras,
            name: str('name'),
            role: str('role'),
            group,
            email: str('email') || null,
            phone: str('phone').replace(/\s/g, '') || null,
            direct: str('direct').replace(/[,;\s]+/g, ' '),
            shared: options
              .filter(o => shared.includes(o.value))
              .map(o => ({ id: o.value, name: o.label })),
          };
          next.people[index ?? next.people.length] = entry;
          break;
        }
        case 'section':
          next.sections[index ?? next.sections.length] = {
            title: str('title'),
            fields: extras,
          };
          break;
      }
    const result = propertyInfoSchema.safeParse(next);
    if (!result.success) {
      const msg = result.error.issues[0].message;
      return setError(
        /^(Too|Invalid)/.test(msg) ? 'Revisa los campos y sus valores.' : msg,
      );
    }
    lock.current = true;
    setBusy(true);
    try {
      await save(
        result.data,
        kind === 'person'
          ? {
              action: 'contact',
              id: person?.contactId,
              revision: person?.version,
              remove: confirm,
              entry: confirm
                ? undefined
                : result.data.people[index ?? info.people.length],
            }
          : undefined,
      );
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <AdminModal
      appearance="editor"
      open
      onClose={() => {
        if (!busy) {
          if (confirm) setConfirm(false);
          else close();
        }
      }}
      title={
        confirm
          ? person?.shared?.length
            ? 'Desvincular contacto'
            : 'Eliminar ' + (person ? 'contacto' : 'sección')
          : title
      }
      maxWidthClassName={
        kind === 'location' ? 'max-w-[720px]' : 'max-w-[600px]'
      }
      footer={
        <EditorActions
          form="info-form"
          busy={busy}
          cancel={() => (confirm ? setConfirm(false) : close())}
          danger={confirm}
          label={
            confirm
              ? person?.shared?.length
                ? 'Desvincular'
                : 'Eliminar'
              : kind === 'person' && shared.length
                ? 'Guardar en ' + (shared.length + 1) + ' inmuebles'
                : !existing && kind === 'section'
                  ? 'Crear sección'
                  : !existing && kind === 'person'
                    ? 'Crear contacto'
                    : 'Guardar cambios'
          }>
          {existing && !confirm && (
            <Button
              variant="ghost"
              className="mr-auto !text-red-700"
              disabled={busy}
              onClick={() => {
                setConfirm(true);
                setError('');
              }}>
              <Trash2 size={15} />
              {person?.shared?.length ? 'Desvincular' : 'Eliminar'}
            </Button>
          )}
        </EditorActions>
      }>
      <form id="info-form" onSubmit={submit}>
        {confirm && (
          <p>
            {person?.shared?.length ? '¿Desvincular' : '¿Eliminar'} «
            {person?.name ?? section?.title}» de este inmueble?
          </p>
        )}
        <fieldset
          className={s.inputs}
          disabled={busy || confirm}
          hidden={confirm}>
          {kind === 'building' && (
            <>
              {input('category', 'Categoría', info.category)}
              {input('classification', 'Clase', info.classification)}
              {input('leed', 'Certificación', info.leed)}
              {input('owner', 'Propiedad', info.owner)}
            </>
          )}
          {kind === 'operation' && (
            <>
              {input('company', 'Empresa', info.company)}
              {input('sap', 'Código SAP', info.sap, 'number')}
              <div className={s.wide}>
                Servicios
                {services.map((value, i) => (
                  <div key={i} className={s.serviceRow}>
                    {picker('services', 'Servicio ' + (i + 1), value, v =>
                      setServices(prev =>
                        prev.map((x, j) => (i === j ? v : x)),
                      ),
                    )}
                    {services.length > 1 && (
                      <Button
                        variant="ghost"
                        aria-label={'Quitar servicio ' + (i + 1)}
                        onClick={() =>
                          setServices(prev => prev.filter((_, j) => j !== i))
                        }>
                        <Trash2 size={15} />
                      </Button>
                    )}
                  </div>
                ))}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!services.at(-1)}
                  onClick={() => setServices(prev => [...prev, ''])}>
                  <Plus size={14} /> Añadir servicio
                </Button>
              </div>
              {input('start', 'Inicio de operaciones', iso(info.start), 'date')}
              {input(
                'end',
                'Cese de operaciones',
                info.end === 'Por validar' ? '' : iso(info.end),
                'date',
              )}
              {info.end === 'Por validar' && (
                <label className={s.wide}>
                  <input type="checkbox" name="clearInvalid" /> Quitar fecha de
                  cese inválida
                </label>
              )}
              {input('zone', 'Zona', info.zone)}
              {input('quadrant', 'Cuadrante', info.quadrant, 'number')}
            </>
          )}
          {kind === 'location' && (
            <>
              {input(
                'district',
                'Distrito',
                info.district,
                'text',
                false,
                true,
              )}
              <LocationFields info={info} radius={visitRadius} />
            </>
          )}
          {kind === 'areas' && (
            <>
              {input(
                'built',
                'Área construida (m²)',
                info.areas[0],
                'number',
                false,
                true,
              )}
              {input('occupied', 'Área ocupada (m²)', info.areas[1], 'number')}
              {input('common', 'Área común (m²)', info.areas[2], 'number')}
            </>
          )}
          {kind === 'note' &&
            input('note', 'Observación', info.note, 'text', false, true)}
          {kind === 'person' && (
            <>
              {input('name', 'Nombre', person?.name, 'text', true, true)}
              <div>
                Grupo
                <SelectField
                  ariaLabel="Grupo"
                  value={group}
                  options={groups
                    .filter(g => g !== 'Equipo GEMA')
                    .map(g => ({ value: g, label: g }))}
                  onChange={value =>
                    setGroup(groups.find(g => g === value) ?? groups[0])
                  }
                  required
                />
              </div>
              {input('role', 'Cargo', person?.role, 'text', true)}
              {input('phone', 'Celular', person?.phone, 'tel')}
              {input('email', 'Correo', person?.email, 'email')}
              {input(
                'direct',
                'Teléfonos fijos',
                person?.direct,
                'tel',
                false,
                true,
              )}
              <div
                className={s.wide}
                onFocus={event => {
                  if (event.target instanceof HTMLInputElement)
                    event.currentTarget.scrollIntoView({ block: 'nearest' });
                }}>
                Otros inmuebles
                <SearchableMultiSelectField
                  selectionNoun="inmuebles"
                  groupSelection
                  values={shared}
                  options={options}
                  onChange={setShared}
                  placeholder="Buscar inmueble"
                  ariaLabel="Otros inmuebles"
                />
                {shared.length > 0 && (
                  <p className={s.scope}>
                    {options
                      .filter(o => shared.includes(o.value))
                      .map(o => o.label)
                      .join(' · ')}
                  </p>
                )}
                {removed.length > 0 && (
                  <p className={s.warning}>
                    Se desvincula de {removed.map(o => o.name).join(', ')}
                  </p>
                )}
              </div>
            </>
          )}
          {kind === 'section' && (
            <>{input('title', 'Título', section?.title, 'text', true, true)}</>
          )}
          <div className={s.extraEditor}>
            {fields.map((field, i) => (
              <div key={field.id} className={s.customRow}>
                {(['label', 'value'] as const).map(k => (
                  <label key={k}>
                    {k === 'label' ? 'Campo' : 'Valor'}
                    <input
                      required
                      maxLength={k === 'label' ? 160 : 2000}
                      value={field[k]}
                      onChange={e =>
                        setFields(
                          fields.map(x =>
                            x.id === field.id
                              ? { ...x, [k]: e.target.value }
                              : x,
                          ),
                        )
                      }
                    />
                  </label>
                ))}
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={'Quitar campo ' + (i + 1)}
                  onClick={() =>
                    setFields(fields.filter(x => x.id !== field.id))
                  }>
                  <Trash2 size={16} />
                </Button>
              </div>
            ))}
            <Button
              size="sm"
              className="justify-self-start"
              variant="outline"
              onClick={e => {
                const container = e.currentTarget.parentElement;
                setFields([
                  ...fields,
                  { label: '', value: '', id: counter.current++ },
                ]);
                requestAnimationFrame(() =>
                  container
                    ?.querySelector<HTMLInputElement>('div:last-of-type input')
                    ?.focus(),
                );
              }}>
              <Plus size={15} />
              Añadir campo
            </Button>
          </div>
        </fieldset>
        {error && (
          <p className="mt-3 text-sm text-red-700" role="alert">
            {error}
          </p>
        )}
      </form>
    </AdminModal>
  );
}
