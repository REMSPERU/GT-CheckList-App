'use client';
import { RequestStatus } from '@/components/ui/request-status';
import { NewVrf } from './new-vrf';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { Parts } from './parts';
import { display } from './catalog';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { Technical } from './technical';
import Link from 'next/link';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Copy,
  Plus,
  Search,
  Trash2,
  X,
  Undo2,
} from 'lucide-react';
import type { AdminPropertyRow, AdminEquipmentTypeRow } from '@/types/admin';

import { formatUbicacion } from '@/lib/ubicacion';
import {
  identifier,
  inventory,
  nextEntry,
  vrfKinds,
  createAssets,
  type Entry,
  fold,
  fromAsset,
  fields,
  type Inventory,
  type Kind,
  type Values,
  type Asset,
} from './inventory';
import s from './form.module.css';

export type Drafts = Record<string, DraftData>;
interface Props {
  drafts: Drafts;
  setDrafts: Dispatch<SetStateAction<Drafts>>;
  property: AdminPropertyRow;
  types: AdminEquipmentTypeRow[];
  initialType: string;
  busy: boolean;
  setBusy: (v: boolean) => void;
}
export function AssetForm({ property, types, ...rest }: Props) {
  const [db, setDb] = useState<Inventory>();
  const [attempt, retry] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    inventory(
      property,
      types,
      AbortSignal.any([ctrl.signal, AbortSignal.timeout(30000)]),
    )
      .then(data => {
        if (!ctrl.signal.aborted) setDb(data);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setFailed(true);
      });
    return () => ctrl.abort();
  }, [property, types, attempt]);
  if (failed)
    return (
      <div role="alert" className={s.warning}>
        No se pudo cargar el inventario.{' '}
        <button
          className={s.link}
          onClick={() => {
            setFailed(false);
            retry(attempt + 1);
          }}>
          Volver a intentar
        </button>
      </div>
    );
  if (!db || db.property.id !== property.id)
    return <RequestStatus>Cargando tipos de activo…</RequestStatus>;
  return <Workspace db={db} {...rest} />;
}
interface DraftData {
  parts?: Record<string, unknown>;
  rows: Entry[];
  values: Values;
  source?: Asset;
  previous?: { source?: Asset; values: Values };
}
const EMPTY_ASSETS: Asset[] = [];
function byType(db: Inventory) {
  const result = new Map<string, Asset[]>();
  for (const a of db.active) {
    const group = result.get(a.id_equipamento);
    if (group) group.push(a);
    else result.set(a.id_equipamento, [a]);
  }
  return result;
}
function Workspace({
  db: initial,
  drafts,
  setDrafts,
  initialType,
  busy,
  setBusy,
}: { db: Inventory } & Omit<Props, 'property' | 'types'>) {
  const [db, setDb] = useState(initial);
  const grouped = useMemo(() => byType(db), [db]);
  const count = (k: Kind) => grouped.get(k.id)?.length ?? 0;
  const [kind, setKind] = useState(
    () =>
      db.kinds.find(k => k.id === initialType) ??
      db.kinds.reduce((best, k) => (count(k) > count(best) ? k : best)),
  );
  const [query, setQuery] = useState('');

  const [createdSystem, rememberSystem] = useState('');
  const [created, setCreated] = useState<{ id: string; codigo: string }[]>([]);
  const assets = grouped.get(kind.id) ?? EMPTY_ASSETS;
  const draftKey = (id: string) => db.property.id + ':' + id;
  const key = draftKey(kind.id);
  const draft = drafts[key] ?? {
    rows: [nextEntry(db, kind.abreviatura, [])],
    values: {},
  };
  const update = (change: Partial<DraftData>) => {
    const next = { ...draft, ...change };
    if (kind.abreviatura === 'VRF' && draft.values.tipo !== next.values.tipo) {
      const generated: Entry[] = [];
      for (const row of next.rows) {
        const { code } = nextEntry(
          db,
          kind.abreviatura,
          generated,
          next.values.tipo,
        );
        generated.push({ ...row, code });
      }
      next.rows = generated;
    }
    setDrafts(prev => ({ ...prev, [key]: next }));
  };
  const matches = db.kinds.filter(k =>
    fold(k.nombre + ' ' + k.abreviatura).includes(fold(query)),
  );

  const { user } = useAdminSession();
  const editor = (
    <Draft
      key={kind.id}
      db={db}
      kind={kind}
      assets={assets}
      data={draft}
      update={update}
      busy={busy}
      setBusy={setBusy}
      done={items => {
        setDb({
          ...db,
          active: [...db.active, ...items],
          all: [...db.all, ...items],
        });
        setDrafts(prev => {
          const copy = { ...prev };
          delete copy[key];
          return copy;
        });
        setCreated(items);
      }}
    />
  );
  if (created.length)
    return (
      <section className={s.panel}>
        <div className={s.title}>
          <h2>
            {createdSystem
              ? createdSystem + ' creado'
              : created.length === 1
                ? 'Activo creado'
                : created.length + ' activos creados'}
          </h2>
          <strong>
            {createdSystem ? created.length + ' activos' : kind.nombre}
          </strong>
        </div>
        <div className={s.block}>
          {created.map(r => (
            <div key={r.id} className={s.result}>
              <b>{r.codigo}</b>
              <Link className={s.back} href={'/admin/equipos/' + r.id}>
                Ver ficha <ArrowRight size={15} />
              </Link>
            </div>
          ))}
        </div>
        <div className={s.bottom}>
          {kind.abreviatura === 'VRF' && (
            <Link
              className={s.back}
              href={
                '/admin/equipos/sistemas?propertyId=' +
                db.property.id +
                '&unidad=' +
                created[0].id
              }>
              {createdSystem ? 'Ver sistema' : 'Asignar a sistema VRV/VRF'}{' '}
              <ArrowRight size={15} />
            </Link>
          )}
          <Link className={s.back} href="/admin/equipos">
            Volver a Activos
          </Link>
          <button
            onClick={() => {
              rememberSystem('');
              setCreated([]);
            }}>
            <Plus size={15} />
            Nuevo activo
          </button>
        </div>
      </section>
    );
  return (
    <div className={s.layout}>
      <aside className={s.panel}>
        <div className={s.find}>
          <h2>
            Tipo de activo<small>{matches.length}</small>
          </h2>
          <div className={s.search}>
            <Search size={16} />
            <input
              type="search"
              aria-label="Buscar tipo"
              placeholder="Buscar tipo o sigla"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </div>
        </div>
        <div className={s.list}>
          {!matches.length && <p className={s.block}>Sin coincidencias</p>}
          {matches
            .sort((a, b) => count(b) - count(a))
            .map(k => (
              <button
                key={k.id}
                disabled={busy}
                aria-pressed={k.id === kind.id}
                onClick={() => setKind(k)}>
                <span>
                  {k.nombre}
                  {drafts[draftKey(k.id)] && k.id !== kind.id && (
                    <small>En edición</small>
                  )}
                </span>
                <small title="Activos vigentes">{count(k)}</small>
                <ChevronRight size={14} />
              </button>
            ))}
        </div>
      </aside>
      {kind.abreviatura === 'VRF' &&
      (user?.role === 'SUPERADMIN' || user?.role === 'SUPERVISOR') ? (
        <NewVrf
          site={db.property.id}
          busy={busy}
          setBusy={setBusy}
          done={(items, code) => {
            rememberSystem(code);
            const createdUnits = items.map(a => ({
              id: a.id,
              codigo: a.code,
              ubicacion: a.place,
              detalle_ubicacion: a.zone || null,
              id_equipamento: kind.id,
              estatus: 'ACTIVO',
              equipment_detail: a.technical ?? null,
            }));
            setDb({
              ...db,
              active: [...db.active, ...createdUnits],
              all: [...db.all, ...createdUnits],
            });
            setCreated(createdUnits);
          }}>
          {editor}
        </NewVrf>
      ) : (
        editor
      )}
    </div>
  );
}

function Reference({
  propertyId,
  assets,
  type,
  apply,
}: {
  propertyId: string;
  assets: Asset[];
  type: string;
  apply: (a: Asset) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState('');
  const [picked, choose] = useState<Asset>();
  const [limit, more] = useState(40);
  const [status, setStatus] = useState<string | null>('');
  const [open, setOpen] = useState(false);
  const request = useRef(0);
  function reset() {
    request.current++;
    choose(undefined);
    setStatus('');
    more(40);
  }
  async function loadAsset(a: Asset) {
    const turn = ++request.current;
    choose(undefined);
    setStatus(null);
    const { data, error } = await getSupabaseClient()
      .from('equipos')
      .select('equipment_detail,estatus')
      .eq('id', a.id)
      .eq('id_property', propertyId)
      .eq('id_equipamento', a.id_equipamento)
      .single();
    if (turn !== request.current) return;
    if (error || !data || data.estatus !== a.estatus) {
      setStatus('La ficha no está disponible. Vuelve a intentarlo.');
      return;
    }
    setStatus('');
    choose({ ...a, equipment_detail: data.equipment_detail });
  }
  const matching = !open
    ? []
    : assets.filter(a =>
        fold(
          [
            a.codigo,
            formatUbicacion(a.ubicacion),
            a.detalle_ubicacion,
            a.equipment_detail?.marca,
            a.equipment_detail?.modelo,
            a.equipment_detail?.marca_motor,
            a.equipment_detail?.modelo_motor,
          ].join(' '),
        ).includes(fold(text)),
      );
  const info = picked ? fromAsset(picked, type).values : {};
  return (
    <>
      <button
        type="button"
        className={s.reference}
        onClick={() => {
          reset();
          setOpen(true);
          setText('');
          dialog.current?.showModal();
        }}>
        <Copy size={15} />
        Reutilizar ficha
      </button>
      <dialog
        ref={dialog}
        onClose={() => {
          reset();
          setOpen(false);
        }}
        className={s.dialog}
        aria-label="Reutilizar ficha">
        <div className={s.heading}>
          <h2>Reutilizar ficha</h2>
          <button
            aria-label="Cerrar"
            type="button"
            onClick={() => dialog.current?.close()}>
            <X size={18} />
          </button>
        </div>
        <div className={s.search}>
          <Search size={16} />
          <input
            type="search"
            aria-label="Buscar activo"
            placeholder="Código, modelo o ubicación"
            value={text}
            onChange={e => {
              setText(e.target.value);
              reset();
            }}
            onKeyDown={e => {
              if (e.key === 'Enter') e.preventDefault();
            }}
          />
        </div>
        <div className={s.list}>
          {matching.slice(0, limit).map(a => (
            <button
              type="button"
              aria-pressed={a.id === picked?.id}
              key={a.id}
              onClick={() => loadAsset(a)}>
              <span>
                {a.codigo}
                <small>
                  {[formatUbicacion(a.ubicacion), a.detalle_ubicacion]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
              <small>
                {[
                  a.equipment_detail?.marca ?? a.equipment_detail?.marca_motor,
                  a.equipment_detail?.modelo ??
                    a.equipment_detail?.modelo_motor,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
              {a.id === picked?.id ? (
                <Check size={16} />
              ) : (
                <ChevronRight size={15} />
              )}
            </button>
          ))}
          {matching.length > limit && (
            <button type="button" onClick={() => more(limit + 40)}>
              Ver más
            </button>
          )}
          {!matching.length && <p className={s.block}>Sin coincidencias</p>}
        </div>
        {status === null ? (
          <RequestStatus>Cargando ficha…</RequestStatus>
        ) : status && (
          <p role="status" className={s.summary}>
            {status}
          </p>
        )}
        {picked && (
          <div className={s.summary}>
            <b>{picked.codigo}</b>
            <p>
              {fields(type, info)
                .filter(f => info[f.key])
                .map(
                  f =>
                    f.label +
                    ' ' +
                    display(f, info[f.key]) +
                    (f.unit
                      ? ' ' + (f.options ? (info[f.unit] ?? '') : f.unit)
                      : ''),
                )
                .join(' · ') || 'Sin datos técnicos para copiar'}
            </p>
          </div>
        )}
        <div className={s.bottom}>
          <small>Se reemplazan los datos técnicos.</small>
          <button
            type="button"
            disabled={!picked || !Object.values(info).some(Boolean)}
            onClick={() => {
              if (picked) {
                apply(picked);
                dialog.current?.close();
              }
            }}>
            Usar ficha <ArrowRight size={15} />
          </button>
        </div>
      </dialog>
    </>
  );
}
function Draft({
  db,
  kind,
  data,
  update,
  assets,
  busy,
  setBusy,
  done,
}: {
  db: Inventory;
  kind: Kind;
  data: DraftData;
  update: (change: Partial<DraftData>) => void;
  assets: Asset[];
  busy: boolean;
  setBusy: (value: boolean) => void;
  done: (items: Asset[]) => void;
}) {
  const { rows, values, source, previous } = data;
  const type = kind.abreviatura;
  const extra = identifier(type);
  const parts = data.parts ?? {};
  const [review, move] = useState(false);
  const [failure, setFailure] = useState('');
  const [amount, setAmount] = useState('1');
  const multi = rows.length > 1;
  const set = (v: Values) => update({ values: v });
  const used = useMemo(
    () => new Set(db.all.map(a => a.codigo?.trim().toUpperCase())),
    [db.all],
  );
  const base = source ? fromAsset(source, type) : { warnings: [] };
  const setRows = (next: Entry[]) => update({ rows: next });
  const add = (n: number, copy?: Entry) => {
    const next = [...rows];
    for (let i = 0; i < n; i++)
      next.push({
        ...nextEntry(db, type, next, values.tipo),
        level: copy?.level ?? '',
        zone: copy?.zone ?? '',
      });
    setRows(next);
    setAmount('1');
  };
  const patch = (id: number, k: keyof Entry, v: string) =>
    setRows(rows.map(r => (r.id === id ? { ...r, [k]: v } : r)));
  const save = async () => {
    if (!review || busy) return;
    setBusy(true);
    setFailure('');
    try {
      done(await createAssets(db, kind, rows, values, parts));
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'No se pudo guardar.');
      move(false);
    } finally {
      setBusy(false);
    }
  };
  const brands = useMemo(
    () =>
      [
        ...new Set([
          ...db.brands.filter(b => b.id === kind.id).map(b => b.name),
          ...assets.map(
            a =>
              (a.equipment_detail?.marca ??
                a.equipment_detail?.marca_motor) as string,
          ),
        ]),
      ]
        .filter(b => b && !/^otr[oa]s?$/i.test(b))
        .sort(),
    [assets, db.brands, kind.id],
  );
  const seen = new Set<string>();
  const conflicts = new Set<string>();
  for (const { code } of rows) {
    if (code && (used.has(code) || seen.has(code))) conflicts.add(code);
    seen.add(code);
  }
  const hasDuplicate = (code: string) => conflicts.has(code);
  const vrv = type === 'VRF';
  const invalid = (vrv && !values.tipo) || rows.some(r => hasDuplicate(r.code));
  const title = rows.length + ' activos';
  const info = fields(type, values).filter(f => values[f.key]);
  const identity = (
    <div className={s.block}>
      <div className={s.heading}>
        <h3>{multi ? 'Activos del grupo' : 'Identificación'}</h3>
        {multi && (
          <button
            type="button"
            className={s.link}
            onClick={() =>
              setRows(rows.map(r => ({ ...r, level: rows[0].level })))
            }
            disabled={!rows[0].level}>
            Usar el nivel de la primera fila
          </button>
        )}
      </div>
      {vrv && (
        <div className={s.grid}>
          <label>
            <span>
              Tipo de unidad <b className={s.required}>*</b>
            </span>
            <select
              required
              value={values.tipo || ''}
              onChange={e => set({ ...values, tipo: e.target.value })}>
              <option value="">Selecciona una unidad</option>
              {Object.keys(vrfKinds).map(v => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        </div>
      )}
      {rows.map((r, i) => (
        <div key={r.id} className={multi ? s.row : s.single}>
          <label>
            <span>
              Código <b className={s.required}>*</b>
            </span>
            <input
              aria-label={'Código ' + (i + 1)}
              required
              pattern="[A-Z0-9]+(-[A-Z0-9]+)+"
              maxLength={50}
              title="Usa letras y números separados por guiones."
              aria-invalid={hasDuplicate(r.code)}
              readOnly={
                vrv &&
                (!values.tipo ||
                  ['condensador', 'evaporador_interior'].includes(
                    vrfKinds[values.tipo],
                  ))
              }
              placeholder={
                vrv && !values.tipo ? 'Elige el tipo de unidad' : undefined
              }
              value={r.code}
              onChange={e =>
                patch(r.id, 'code', e.target.value.toUpperCase().trim())
              }
            />
            {hasDuplicate(r.code) && <em>Código en uso</em>}
          </label>
          <label>
            <span>
              Nivel <b className={s.required}>*</b>
            </span>
            <select
              aria-label={'Nivel ' + (i + 1)}
              required
              value={r.level}
              onChange={e => patch(r.id, 'level', e.target.value)}>
              <option value="">Seleccionar</option>
              {db.levels.map(l => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Zona o ambiente
            <input
              placeholder="Ej. Hall principal"
              maxLength={200}
              value={r.zone}
              onChange={e => patch(r.id, 'zone', e.target.value)}
            />
          </label>
          <label>
            N.º de serie
            <input
              maxLength={100}
              value={r.serial}
              onChange={e => patch(r.id, 'serial', e.target.value)}
            />
          </label>
          {extra && (
            <label className={s.secondary}>
              {extra.label}
              <input
                aria-label={extra.label + ' ' + (i + 1)}
                type={extra.numeric ? 'number' : 'text'}
                min={1}
                value={r.identifier ?? ''}
                onChange={e => patch(r.id, 'identifier', e.target.value)}
              />
            </label>
          )}
          {multi && (
            <div className={s.actions}>
              <button
                title="Duplicar ubicación"
                aria-label={'Duplicar ubicación ' + (i + 1)}
                type="button"
                disabled={rows.length >= 100}
                onClick={() => add(1, r)}>
                <Copy size={16} />
              </button>
              <button
                title="Quitar fila"
                aria-label={'Quitar fila ' + (i + 1)}
                type="button"
                disabled={rows.length === 1}
                onClick={() => setRows(rows.filter(x => x.id !== r.id))}>
                <Trash2 size={16} />
              </button>
            </div>
          )}
        </div>
      ))}
      {rows.length < 100 && (
        <div className={s.add}>
          <small>Cantidad</small>
          <input
            aria-label="Cantidad de filas"
            type="text"
            inputMode="numeric"
            value={amount}
            maxLength={3}
            onChange={e => setAmount(e.target.value.replace(/\D/g, ''))}
          />
          <button
            disabled={
              !Number.isInteger(+amount) ||
              +amount < 1 ||
              +amount > 100 - rows.length
            }
            type="button"
            onClick={() => add(+amount)}>
            <Plus size={15} />
            Añadir {amount === '1' ? 'activo' : 'activos'}
          </button>
        </div>
      )}
    </div>
  );

  const technical = (
    <div className={s.block}>
      <div className={s.heading}>
        <h3>{multi ? 'Ficha técnica común' : 'Ficha técnica'}</h3>
        {assets.length > 0 && (
          <Reference
            propertyId={db.property.id}
            type={type}
            assets={assets}
            apply={a =>
              update({
                source: a,
                previous: { source, values },
                values: fromAsset(a, type).values,
              })
            }
          />
        )}
      </div>
      {source && (
        <div className={s.origin}>
          <Copy size={15} />
          <strong>{source.codigo}</strong>
          <span>{formatUbicacion(source.ubicacion)}</span>
          {previous && (
            <button
              className={s.link}
              type="button"
              onClick={() => update({ ...previous, previous: undefined })}>
              <Undo2 size={14} />
              Deshacer copia
            </button>
          )}
        </div>
      )}
      {base.warnings
        .filter(w => !values[w.key])
        .map(w => (
          <p className={s.warning} key={w.key}>
            {w.message}
          </p>
        ))}
      <Technical type={type} values={values} set={set} brands={brands} />
      <Parts type={type} data={parts} change={p => update({ parts: p })} />
    </div>
  );
  return (
    <form
      className={s.panel}
      onSubmit={e => {
        e.preventDefault();
        if (!invalid && !review) {
          setFailure('');
          move(true);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }}>
      <div className={s.title}>
        <h2>{kind.nombre}</h2>
        <strong>
          {review
            ? 'Revisar datos'
            : multi
              ? title
              : assets.length === 1
                ? '1 vigente'
                : assets.length + ' vigentes'}
        </strong>
      </div>
      {review ? (
        <div className={s.block}>
          <h3>{multi ? 'Activos del grupo' : 'Identificación'}</h3>
          {rows.map(r => (
            <div className={s.result} key={r.id}>
              <b>{r.code}</b>
              <span>
                {[
                  formatUbicacion(r.level),
                  r.zone,
                  r.serial,
                  extra && r.identifier ? extra.label + ' ' + r.identifier : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
          ))}
          <Parts type={type} data={parts} change={() => {}} review />
          {info.length > 0 && (
            <>
              <h3>Ficha técnica</h3>
              <dl className={s.grid}>
                {info.map(f => (
                  <div key={f.key}>
                    <dt>{f.label}</dt>
                    <dd>
                      {display(f, values[f.key])}{' '}
                      {f.unit ? (f.options ? values[f.unit] : f.unit) : ''}
                    </dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </div>
      ) : (
        <>
          {identity}
          {technical}
        </>
      )}
      <div className={s.bottom}>
        {failure && (
          <p role="alert" className={s.warning}>
            {failure}
          </p>
        )}
        {review ? (
          <>
            <button
              type="button"
              className={s.edit}
              disabled={busy}
              onClick={() => move(false)}>
              <ArrowLeft size={15} />
              Editar
            </button>
            <button type="button" disabled={busy} onClick={save}>
              {busy ? 'Guardando…' : multi ? 'Crear ' + title : 'Crear activo'}
              <Check size={16} />
            </button>
          </>
        ) : (
          <>
            <small>
              {fields(type, values).some(f => f.required)
                ? 'Tipo de bomba obligatorio'
                : multi
                  ? 'La ficha se aplica a los ' + title
                  : null}
            </small>
            <button type="submit" disabled={invalid}>
              Revisar <ArrowRight size={16} />
            </button>
          </>
        )}
      </div>
    </form>
  );
}
