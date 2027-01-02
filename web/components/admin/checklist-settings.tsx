'use client';
import { LoadingPanel } from '@/components/ui/request-status';
import { useEffect, useMemo, useRef, useState } from 'react';
import { propertyChecklistHref } from '@/lib/property-checklist-routes';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ChevronRight,
  ChevronLeft,
  Search,
  Pencil,
  X,
  DoorOpen,
  ClipboardList,
  Plus,
} from 'lucide-react';
import {
  categoryName,
  propertyChecklistGroups,
  questionLabel,
  type ChecklistAsset,
} from '@/lib/checklist-components';
import type { AdminEquipmentTypeRow, AdminPropertyRow } from '@/types/admin';
import { loadPropertySettings } from '@/services/admin/checklist-settings.service';
import { applicableWeightPercentages } from '@/utils/checklist-score';
import { AssetQuestionOptions } from './asset-checklist-questions';
import { TemplateForm } from './checklist-property-template-editor';
import { RemoveChecklistSetting } from './remove-checklist-setting';
import ChecklistRooms from './checklist-rooms';
import { FilterPicker } from './operation-subcategory-picker';
import s from './checklist-settings.module.css';

import { vrfLabels, vrfKinds, type VrfKind } from '@/lib/vrf-templates';
type Data = Awaited<ReturnType<typeof loadPropertySettings>>;

const norm = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
const sort = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });

function settingsRows(
  assets: ChecklistAsset[],
  types: AdminEquipmentTypeRow[],
  data: Data,
) {
  const byId = new Map(assets.map(a => [a.id, a]));
  const names = new Map(types.map(t => [t.id, t]));
  return propertyChecklistGroups(assets, types)
    .flatMap(group => {
      const owner = names.get(group.value)!;
      const category = owner.systemName || 'Otros';
      return group.targets.flatMap(target => {
        const vrf = names.get(target.id)?.abreviatura === 'VRF';
        const kinds: (VrfKind | undefined)[] = vrf
          ? [...vrfKinds, undefined]
          : [undefined];
        return kinds.flatMap(kind => {
          const key = kind ? target.id + '/' + kind : target.id;
          const template = data.published.get(key);
          const fallback =
            kind && !template ? data.published.get(target.id) : undefined;
          const questions = template?.questions ?? fallback?.questions ?? [];
          const origin =
            template?.version || fallback?.version
              ? 'Del inmueble'
              : questions.length
                ? 'General'
                : 'Sin plantilla';
          const items = [...target.assets.entries()]
            .filter(([id]) => !vrf || data.kinds.get(id) === kind)
            .map(([id, parentCode]) => {
              const code = parentCode || byId.get(id)?.codigo || 'Sin código';
              const excluded = data.excluded.get(id) ?? [];
              const omit = questions.filter(q => excluded.includes(q.id));
              return { id, code, excluded, omit };
            })
            .sort((a, b) => sort.compare(a.code, b.code));
          if (vrf && !kind && !items.length) return [];
          const name = vrf
            ? 'VRV/VRF · ' + (kind ? vrfLabels[kind] : 'Otros activos')
            : categoryName(owner.nombre) +
              (target.id !== group.value || group.targets.length > 1
                ? ' · ' + target.label
                : '');
          return {
            type: key,
            kind,
            typeId: target.id,
            owner: owner.id,
            name,
            category,
            origin,
            questions,
            version: template?.version,
            items,
            changes: items.filter(i => i.omit.length).length,
          };
        });
      });
    })
    .sort(
      (a, b) =>
        sort.compare(a.category, b.category) || sort.compare(a.name, b.name),
    );
}
type Entry = ReturnType<typeof settingsRows>[number];

function QuestionList({
  row,
  select,
}: {
  row: Entry;
  select: (q: string) => void;
}) {
  const weights = applicableWeightPercentages(row.questions);
  if (!row.questions.length)
    return <p className={s.empty}>Sin preguntas asignadas</p>;
  return (
    <div className={s.questions}>
      <div className={s.thead}>
        <span>Pregunta</span>
        <span>Peso</span>
        <span>No aplica</span>
      </div>
      {row.questions.map((q, i) => {
        const n = row.items.filter(a => a.omit.some(o => o.id === q.id)).length;
        return (
          <div key={q.id}>
            <span>
              <small>{i + 1}</small>
              {questionLabel(q.text)}
            </span>
            <strong>
              {weights.has(q.id) ? weights.get(q.id) + ' %' : '—'}
            </strong>
            {n ? (
              <button type="button" onClick={() => select(q.id)}>
                {n} {n === 1 ? 'activo' : 'activos'}
                <ChevronRight size={13} />
              </button>
            ) : (
              <span>—</span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function TypeQuestions({
  propertyId,
  onRemoved,
  propertyName,
  row,
  initialFilter,
  initialAsset,
  save,
  edit,
}: {
  propertyId: string;
  onRemoved: (message: string) => void;
  propertyName: string;
  row: Entry;
  initialFilter: string;
  initialAsset: string;
  save: (id: string, ids: string[]) => void;
  edit: () => void;
}) {
  const [selection, setSelection] = useState({
    id: initialAsset,
    filter: initialFilter,
  });
  const { id, filter } = selection;
  const question = row.questions.find(q => q.id === filter);
  const pool = filter
    ? row.items.filter(i =>
        question ? i.omit.some(q => q.id === question.id) : i.omit.length,
      )
    : row.items;
  const active = pool.find(i => i.id === id) ?? (filter ? pool[0] : undefined);
  const index = active ? pool.indexOf(active) : -1;
  function select(next: string, group = '') {
    setSelection({ id: next, filter: group });
  }
  return (
    <section className={s.detail}>
      <header>
        <div>
          <h2>{row.name}</h2>
          <span>
            {row.origin === 'Del inmueble'
              ? propertyName
              : row.origin === 'General'
                ? 'Plantilla general'
                : row.origin}
            {row.version ? ' · Versión ' + row.version : ''} ·{' '}
            {row.items.length} {row.items.length === 1 ? 'activo' : 'activos'}
          </span>
        </div>
        <div className={s.management}>
          <button type="button" className={s.line} onClick={edit}>
            <Pencil size={14} />
            {row.questions.length ? 'Editar plantilla' : 'Crear plantilla'}
          </button>
          {!!row.version && !row.kind && (
            <RemoveChecklistSetting
              key={row.type}
              kind="template"
              propertyId={propertyId}
              target={row.type}
              version={row.version}
              name={row.name + ' · ' + propertyName}
              onRemoved={onRemoved}
            />
          )}
        </div>
      </header>
      {!!row.questions.length && (
        <div className={s.scope}>
          <FilterPicker
            className={s.choose}
            label="Activo de la plantilla"
            noun="activo"
            allLabel="Todos los activos"
            value={active?.id ?? ''}
            options={pool.map(i => ({ key: i.id, name: i.code }))}
            onChange={key => select(key, key ? filter : '')}
          />
          {active && (
            <div className={s.step}>
              <button
                type="button"
                aria-label="Activo anterior"
                disabled={index <= 0}
                onClick={() => select(pool[index - 1].id, filter)}>
                <ChevronLeft size={16} />
              </button>
              <span>
                {index + 1} de {pool.length}
              </span>
              <button
                type="button"
                aria-label="Activo siguiente"
                disabled={index >= pool.length - 1}
                onClick={() => select(pool[index + 1].id, filter)}>
                <ChevronRight size={16} />
              </button>
            </div>
          )}
          {row.changes > 0 && (
            <button
              type="button"
              className={s.review}
              aria-pressed={filter === 'any'}
              onClick={() => select('', filter === 'any' ? '' : 'any')}>
              {row.changes} con excepciones
            </button>
          )}
        </div>
      )}
      <div className={s.filterRow} data-open={!!question}>
        <div>
          {question && (
            <button className={s.tag} type="button" onClick={() => select('')}>
              No aplica · {questionLabel(question.text)} <X size={14} />
            </button>
          )}
        </div>
      </div>
      {active ? (
        <AssetQuestionOptions
          key={active.id}
          assetId={active.id}
          questions={row.questions}
          excluded={active.excluded}
          onSaved={ids => {
            if (
              (question && !ids.includes(question.id)) ||
              (filter === 'any' && !row.questions.some(q => ids.includes(q.id)))
            )
              setSelection(latest =>
                latest === selection ? { id: active.id, filter: '' } : latest,
              );
            save(active.id, ids);
          }}
        />
      ) : (
        <QuestionList row={row} select={q => select('', q)} />
      )}
    </section>
  );
}

function PropertyPicker({ property }: { property: AdminPropertyRow }) {
  const router = useRouter();
  const [options, setOptions] = useState<{ name: string; key: string }[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const all: { name: string; key: string }[] = [];
      for (let start = 0; ; start += 500) {
        const { data, error } = await getSupabaseClient()
          .from('properties')
          .select('id,name')
          .eq('is_active', true)
          .order('name')
          .order('id')
          .range(start, start + 499)
          .abortSignal(controller.signal);
        if (error) throw error;
        all.push(...data.map(p => ({ name: p.name, key: p.id })));
        if (data.length < 500) break;
      }
      if (!controller.signal.aborted) setOptions(all);
    }
    void load().catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, []);
  if (error)
    return <span role="alert">No se pudieron cargar los inmuebles.</span>;
  return (
    <FilterPicker
      className={s.picker}
      label="Inmueble"
      noun="inmueble"
      required
      allLabel="Buscar inmueble"
      value={property.id}
      options={
        options.some(o => o.key === property.id)
          ? options
          : [{ key: property.id, name: property.name }, ...options]
      }
      onChange={id => {
        if (id !== property.id)
          router.push(
            propertyChecklistHref(id, 'plantillas', { origen: 'inmueble' }),
          );
      }}
    />
  );
}

export default function Settings({
  property,
  assets,
  equipmentTypes,
  section,
}: {
  property: AdminPropertyRow;
  assets: ChecklistAsset[];
  equipmentTypes: AdminEquipmentTypeRow[];
  section: string;
}) {
  const params = useSearchParams();
  const rooms = section === 'entornos';
  const [data, setData] = useState<Data | null>();
  const vrfType = equipmentTypes.find(t => t.abreviatura === 'VRF')?.id;
  const [attempt, reload] = useState(0);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(params.get('tipoProgramado') ?? '');
  const [origin, setOrigin] = useState(
    params.get('origen') === 'inmueble' ? 'Del inmueble' : '',
  );

  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4200);
    return () => clearTimeout(timer);
  }, [notice]);
  const [creating, setCreating] = useState(false);
  const [edit, setEdit] = useState<Entry>();
  const vrfTemplate = useMemo(
    () =>
      edit?.kind
        ? {
            version: edit.version ?? 0,
            questions: edit.questions.map(q => ({
              id: q.id,
              text: q.text,
              weight: Number(q.weight),
            })),
          }
        : undefined,
    [edit],
  );
  const typeIds = useMemo(
    () =>
      [
        ...new Set(
          assets.flatMap(a => (a.id_equipamento ? [a.id_equipamento] : [])),
        ),
      ]
        .sort()
        .join(','),
    [assets],
  );
  useEffect(() => {
    const ctrl = new AbortController();
    loadPropertySettings(
      property.id,
      typeIds ? typeIds.split(',') : [],
      ctrl.signal,
      vrfType,
    ).then(
      result => {
        if (!ctrl.signal.aborted) setData(result);
      },
      () => {
        if (!ctrl.signal.aborted) setData(null);
      },
    );
    return () => ctrl.abort();
  }, [property.id, typeIds, attempt, vrfType]);
  const catalog = useMemo(
    () => (data ? settingsRows(assets, equipmentTypes, data) : []),
    [assets, equipmentTypes, data],
  );
  const available = catalog.filter(row => !row.version);
  const term = norm(search);
  const rows = catalog.filter(
    r =>
      (!origin || origin === r.origin) &&
      (!term ||
        norm(r.category + ' ' + r.name).includes(term) ||
        r.items.some(i => norm(i.code).includes(term))),
  );
  const picked =
    rows.find(r => r.type === selected) ??
    rows.find(r => r.changes > 0) ??
    rows.find(r => r.questions.length) ??
    rows[0];
  const exact =
    picked?.items.find(i => term && norm(i.code) === term)?.id ?? '';
  const deepLink =
    section === 'excepciones' &&
    !term &&
    picked?.type === params.get('tipoProgramado')
      ? (params.get('pregunta') ?? '')
      : '';
  const list = useRef<HTMLDivElement>(null);
  const selection = picked?.type;
  useEffect(() => {
    const box = list.current;
    if (!box || !selection) return;
    const showSelected = () => {
      const button = box.querySelector('button[aria-pressed="true"]');
      if (!button) return;
      const { top, bottom } = box.getBoundingClientRect();
      const item = button.getBoundingClientRect();
      const header = box.querySelector('h3')?.offsetHeight ?? 0;
      if (item.top < top + header) box.scrollTop += item.top - top - header;
      else if (item.bottom > bottom) box.scrollTop += item.bottom - bottom;
    };
    const observer = new ResizeObserver(showSelected);
    observer.observe(box);
    return () => observer.disconnect();
  }, [selection, section, term, origin, edit]);

  function showRooms(next: boolean) {
    setCreating(false);
    const url = new URL(window.location.href);
    url.searchParams.set('checklistSection', next ? 'entornos' : 'plantillas');
    url.searchParams.delete('diseno');
    url.searchParams.delete('pregunta');
    if (picked) url.searchParams.set('tipoProgramado', picked.type);
    window.history.replaceState(null, '', url);
  }
  function save(id: string, ids: string[]) {
    setData(
      prev =>
        prev && { ...prev, excluded: new Map(prev.excluded).set(id, ids) },
    );
  }
  return (
    <div className={s.settings}>
      {!edit && (
        <div className={s.top}>
          <div
            className={s.switch}
            role="group"
            aria-label="Configuración de checklists">
            <button
              type="button"
              aria-pressed={!rooms}
              onClick={() => showRooms(false)}>
              <ClipboardList size={16} />
              Categorías
            </button>
            <button
              type="button"
              aria-pressed={rooms}
              onClick={() => showRooms(true)}>
              <DoorOpen size={16} />
              Cuartos técnicos
            </button>
          </div>
          {!rooms && data && (
            <button
              className={s.newChecklist}
              type="button"
              aria-expanded={creating}
              onClick={() => setCreating(!creating)}>
              {creating ? <X size={16} /> : <Plus size={16} />}
              {creating ? 'Cancelar' : 'Nuevo checklist'}
            </button>
          )}
        </div>
      )}
      {rooms ? (
        <ChecklistRooms
          propertyId={property.id}
          equipmentTypes={equipmentTypes}
        />
      ) : edit ? (
        <section className={s.editor}>
          <TemplateForm
            propertyId={property.id}
            propertyLabel={property.name}
            equipamentoId={edit.typeId}
            vrfKind={edit.kind}
            vrfTemplate={vrfTemplate}
            title={edit.name}
            onClose={() => setEdit(undefined)}
            onPublished={() => {
              setSelected(edit.type);
              setOrigin('');
              reload(v => v + 1);
            }}
          />
        </section>
      ) : !data ? (
        data === null ? (
          <p role="alert">
            No se pudo cargar la configuración.{' '}
            <button type="button" onClick={() => reload(v => v + 1)}>
              Reintentar
            </button>
          </p>
        ) : (
          <LoadingPanel>Cargando plantillas…</LoadingPanel>
        )
      ) : creating ? (
        <section className={s.create}>
          <h2>Nuevo checklist</h2>
          {available.length ? (
            <FilterPicker
              required
              grouped
              className={s.newPicker}
              label="Tipo de activo del checklist"
              allLabel="Seleccionar tipo de activo"
              noun="tipo de activo"
              options={available.map(row => ({
                key: row.type,
                category: row.category,
                name: row.name,
                count: row.items.length,
              }))}
              value=""
              onChange={key => {
                const target = available.find(r => r.type === key);
                if (!target) return;
                setCreating(false);
                setSearch('');
                setOrigin('');
                setSelected(key);
                setEdit(target);
              }}
            />
          ) : (
            <p>
              {catalog.length
                ? 'Todos los tipos de activo ya tienen una plantilla propia.'
                : 'Este inmueble no tiene activos disponibles.'}
            </p>
          )}
        </section>
      ) : (
        <>
          <div className={s.toolbar}>
            <label>
              <Search size={16} />
              <input
                type="search"
                aria-label="Buscar en Configuración"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Buscar por tipo de activo o código"
              />
            </label>
            <FilterPicker
              className={s.picker}
              label="Origen"
              noun="origen"
              options={['Del inmueble', 'General', 'Sin plantilla'].map(
                name => ({
                  name: name === 'Del inmueble' ? 'Inmueble' : name,
                  key: name,
                }),
              )}
              value={origin}
              onChange={setOrigin}
              allLabel="Todas las plantillas"
            />
            {origin === 'Del inmueble' && (
              <PropertyPicker property={property} />
            )}
          </div>
          {notice && (
            <p role="status" className={s.notice}>
              {notice}
            </p>
          )}
          {!picked ? (
            <p className={s.empty} role="status">
              {!catalog.length ? (
                'Este inmueble no tiene activos disponibles.'
              ) : !term && origin === 'Del inmueble' ? (
                <>
                  Este inmueble aún no tiene plantillas propias.{' '}
                  <button
                    type="button"
                    className={s.line}
                    onClick={() => setOrigin('')}>
                    Ver todas las plantillas
                  </button>
                </>
              ) : (
                'Sin coincidencias'
              )}
            </p>
          ) : (
            <div className={s.split}>
              <div
                ref={list}
                className={s.list}
                role="group"
                aria-label="Tipos de activo">
                {[...new Set(rows.map(r => r.category))].map(cat => (
                  <section key={cat}>
                    <h3>{cat}</h3>
                    {rows
                      .filter(r => r.category === cat)
                      .map(r => (
                        <button
                          key={r.type}
                          aria-pressed={r === picked}
                          type="button"
                          onClick={() => setSelected(r.type)}>
                          <span>{r.name}</span>
                          <small title="Preguntas">
                            {r.questions.length || '—'}
                          </small>
                          <ChevronRight size={14} />
                        </button>
                      ))}
                  </section>
                ))}
              </div>
              <TypeQuestions
                propertyId={property.id}
                onRemoved={msg => {
                  setNotice(msg);
                  setData(undefined);
                  setOrigin('');
                  setSelected(picked.type);
                  reload(v => v + 1);
                }}
                propertyName={property.name}
                key={[picked.type, exact, deepLink].join('/')}
                row={picked}
                initialAsset={exact}
                initialFilter={deepLink}
                save={save}
                edit={() => setEdit(picked)}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
