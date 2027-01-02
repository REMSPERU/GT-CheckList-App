'use client';
import { RequestStatus } from '@/components/ui/request-status';
import { equipmentQr } from '@/lib/equipment-qr';
import { useState, useEffect, useRef, useMemo, useId } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import QRCode from 'react-qr-code';
import {
  ArrowLeft,
  PanelLeftOpen,
  PanelLeftClose,
  Printer,
  ArrowUpRight,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Check,
  Pencil,
  Search,
  MapPin,
  Camera,
  X,
} from 'lucide-react';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { formatUbicacion } from '@/lib/ubicacion';
import { getAdminEquipmentById } from '@/services/admin/equipments.service';
import { listAdminChecklistResponses } from '@/services/admin/checklist.service';
import { getChecklistWeightedScore } from '@/utils/checklist-score';
import type {
  AdminChecklistResponseRow as Inspection,
  AdminEquipmentDetailRow as Asset,
} from '@/types/admin';
import { getGemaPermissions } from '../../../types/gema-role';
import { AssetHistory } from '@/app/admin/equipos/_inventory/asset-preview';
import { fold } from '@/app/admin/equipos/nuevo/_form/inventory';
import { assetReportReturn } from '@/lib/property-checklist-routes';
import { EquipmentForm } from './equipment-form';
import { ChecklistComponents } from './checklist-components';
import { ElectricalPanelDetail } from './electrical-panel-detail';
import { QrPrintCard } from './qr/qr-print-card';
import { specs, detail, typeOf } from './equipment-detail/fields';
import {
  checklistChildren,
  checklistTargets,
  ChecklistPlan,
  RelatedAsset,
  useAssetMovement,
} from './equipment-detail/asset-context';
import { EquipmentDetailLoading } from './equipment-detail/loading';
import s from './equipment-detail/styles.module.css';

type Peer = Pick<Asset, 'id' | 'codigo' | 'ubicacion' | 'detalle_ubicacion'>;

type RecordSet = {
  asset: Asset;
  checks?: Inspection[] | null;
  targets: ReturnType<typeof checklistTargets> | null;
  photo: string;
};
const date = (v: string | null) =>
  v
    ? new Date(v).toLocaleDateString('es-PE', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'America/Lima',
      })
    : '—';
const place = (e: Peer) =>
  [formatUbicacion(e.ubicacion), e.detalle_ubicacion]
    .filter(Boolean)
    .join(' · ');
function status(r: Inspection) {
  if (r.estado_operatividad === 'stand_by') return 'Stand by';
  if (r.estado_operatividad === 'inoperativo') return 'Inoperativo';
  return r.total_observed ? 'Operativo con observaciones' : 'Operativo';
}
function percent(r: Inspection) {
  const n = getChecklistWeightedScore(r).percent;
  return n === null ? '—' : Number(n.toFixed(2)) + ' %';
}
const compareCodes = new Intl.Collator('es-PE', {
  numeric: true,
  sensitivity: 'base',
});
function orderPeers(peers: Peer[]) {
  return peers.sort((a, b) =>
    compareCodes.compare(a.codigo ?? '', b.codigo ?? ''),
  );
}

const PAGE_SIZE = 60;
async function listPeers(property: string, type: string, signal: AbortSignal) {
  const load = async (start: number, size: number) => {
    const { data, error, count } = await getSupabaseClient()
      .from('equipos')
      .select(
        'id,codigo,ubicacion,detalle_ubicacion,estatus',
        start === 0 ? { count: 'exact' } : {},
      )
      .eq('id_property', property)
      .eq('id_equipamento', type)
      .order('codigo')
      .order('id')
      .range(start, start + size - 1)
      .abortSignal(signal);
    if (error) throw error;
    return { data, count };
  };
  const { data: rows, count } = await load(0, 1000);
  const size = rows.length;
  // La primera respuesta determina el límite real de filas de la API.
  if (!size || !count || size >= count) return rows;
  for (let start = size; start < count; start += 2 * size) {
    const pages = await Promise.all(
      [start, start + size]
        .filter(offset => offset < count)
        .map(offset => load(offset, size)),
    );
    for (const page of pages) rows.push(...page.data);
  }
  return rows;
}

function useDirectory(asset: Asset | undefined, open: boolean) {
  const property = asset?.id_property,
    type = asset?.id_equipamento;
  const [directory, set] = useState<{
    property: string;
    type: string;
    rows: Awaited<ReturnType<typeof listPeers>> | null;
  }>();

  const rows =
    directory && directory.property === property && directory.type === type
      ? directory.rows
      : undefined;
  useEffect(() => {
    if (!open || !property || !type || rows !== undefined) return;
    const ctrl = new AbortController();
    listPeers(property, type, ctrl.signal)
      .catch(() => null)
      .then(result => {
        if (!ctrl.signal.aborted) set({ property, type, rows: result });
      });
    return () => ctrl.abort();
  }, [open, property, type, rows]);
  const peers = useMemo(
    () =>
      orderPeers(
        (rows ?? []).filter(
          p =>
            p.id === asset?.id ||
            !['INACTIVO', 'DADO DE BAJA'].includes(
              p.estatus?.trim().toUpperCase() ?? '',
            ),
        ),
      ),
    [asset?.id, rows],
  );
  return {
    peers,
    loading: rows === undefined,
    unavailable: rows === null,
    retry: () => set(undefined),
    update: (next: Asset) =>
      set(d =>
        d?.rows
          ? { ...d, rows: d.rows.map(p => (p.id === next.id ? next : p)) }
          : d,
      ),
  };
}

export function EquipmentDetailView({
  embeddedBack,
  onReturn,
  onSaved,
}: {
  onReturn?: () => void;
  onSaved?: () => void;
  embeddedBack?: string;
}) {
  const { user, isCheckingSession } = useAdminSession();
  const search = useSearchParams();
  const path = usePathname();
  const id =
    (onReturn
      ? search.get('ficha')
      : embeddedBack
        ? search.get('equipmentId')
        : path.split('/').filter(Boolean).at(-1)) ?? '';
  const historyOpen = search.get('historial') === '1';
  const [revision, refresh] = useState(0);
  const panelId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<number | null>(null);

  const [data, loaded] = useState<RecordSet>();
  const { peers, loading, unavailable, retry, update } = useDirectory(
    data?.asset,
    open,
  );
  const [error, failed] = useState(false);

  const [editing, edit] = useState(search.get('editar') === '1');
  const [settings, configure] = useState(false);
  const permissions = getGemaPermissions(user?.role ?? null);
  const admin = user?.role === 'SUPERADMIN';
  const [edits, markEdited] = useState(0);
  const activity = useAssetMovement(
    id,
    admin && !isCheckingSession,
    historyOpen,
    revision + edits,
  );
  const movement = activity?.link ?? null;
  function closeEditor() {
    edit(false);
    if (search.has('editar')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('editar');
      window.history.replaceState(
        onReturn ? { fromList: true } : null,
        '',
        url,
      );
    }
  }

  const [message, notify] = useState('');
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => notify(''), 3600);
    return () => window.clearTimeout(timer);
  }, [message]);
  const directory = useRef<HTMLDivElement>(null);
  const [filter, query] = useState('');
  const allowed =
    !isCheckingSession && !!user?.is_active && permissions.canViewInventory;
  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    const { signal } = controller;
    const client = getSupabaseClient();
    const checks = listAdminChecklistResponses(
      client,
      { assetId: id, page: 1, pageSize: 5 },
      false,
      signal,
    )
      .then(d => d.items)
      .catch(() => null);
    Promise.all([
      getAdminEquipmentById(client, id, signal),
      checklistChildren(id, signal).catch(() => null),
    ])
      .then(async ([asset, children]) => {
        if (!asset?.id_property || !asset.id_equipamento)
          throw Error('Activo no disponible');
        const targets = children ? checklistTargets(asset, children) : null;
        if (signal.aborted) return;
        const image = asset.propertyImageUrl ?? '';
        loaded({
          asset,
          targets,
          photo: /^https?:\/\//.test(image) ? image : '',
        });
        const results = await checks;
        if (!signal.aborted)
          loaded(d => (d?.asset.id === id ? { ...d, checks: results } : d));
      })
      .catch(() => {
        if (!controller.signal.aborted) failed(true);
      });
    return () => controller.abort();
  }, [id, allowed, revision]);
  const currentId = data?.asset.id;
  useEffect(() => {
    const box = directory.current;
    const active = box?.querySelector<HTMLElement>(
      'button[aria-pressed="true"]',
    );
    if (!box || !active) return;
    const bounds = box.getBoundingClientRect(),
      row = active.getBoundingClientRect();
    if (row.top < bounds.top || row.bottom > bounds.bottom)
      box.scrollTop += row.top - bounds.top - (bounds.height - row.height) / 2;
  }, [currentId, open, filter, peers, page]);
  function go(nextId: string) {
    if (editing || nextId === id) return;
    setPage(null);
    failed(false);
    notify('');
    configure(false);
    const url = new URL(window.location.href);
    url.searchParams.delete('editar');
    if (onReturn) url.searchParams.set('ficha', nextId);
    else if (embeddedBack) url.searchParams.set('equipmentId', nextId);
    else url.pathname = '/admin/equipos/' + nextId;
    window.history.replaceState(onReturn ? { fromList: true } : null, '', url);
    window.scrollTo({
      top: 0,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    });
  }
  if (isCheckingSession || (allowed && !data && !error))
    return <EquipmentDetailLoading />;
  if (!allowed || !data)
    return (
      <div className={s.root}>
        {error ? (
          <>
            <p>No se pudo abrir la ficha.</p>
            <Link
              href="/admin/equipos"
              onNavigate={ev => {
                if (onReturn) {
                  ev.preventDefault();
                  onReturn();
                }
              }}>
              Volver a Activos
            </Link>
          </>
        ) : (
          'Acceso restringido.'
        )}
      </div>
    );
  const { asset, checks, photo, targets } = data;
  const components = targets?.filter(t => t.id !== asset.id) ?? [];
  const plan = (
    <ChecklistPlan key={'plan-' + asset.id} asset={asset} targets={targets} />
  );
  const e = asset;
  const waiting = id !== asset.id;
  const report = assetReportReturn(search.get('returnTo'), e.id_property);
  const rawBack = search.get('back');
  const backHref =
    embeddedBack ??
    report?.href ??
    '/admin/equipos' + (rawBack ? '?' + rawBack : '');
  const head = (
    <div className={s.code}>
      {(/VRV|VRF/i.test(e.equipmentName || '') ||
        /-VR[FV]-/.test(e.codigo || '')) && (
        <div className="mb-2 flex flex-wrap gap-2">
          <a
            className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-900 hover:bg-emerald-100"
            href={
              '/admin/equipos/sistemas?propertyId=' +
              e.id_property +
              '&unidad=' +
              id
            }>
            Ver sistema VRV/VRF
          </a>
          <a
            className="rounded-md border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            href={
              '/admin/equipos/sistemas?propertyId=' +
              e.id_property +
              '&unidad=' +
              id +
              '&checklist=unidad'
            }>
            Checklist del sistema
          </a>
        </div>
      )}
      <h1>{e.codigo || 'Sin código'}</h1>
      <span>
        {e.equipmentName}{' '}
        {e.systemName && (
          <>
            <i>·</i> {e.systemName}
          </>
        )}
      </span>
    </div>
  );
  const address = (
    <div className={s.location}>
      <MapPin size={15} />
      {place(e) || 'Sin ubicación'}
    </div>
  );
  const term = fold(filter);
  const matches = term
    ? peers.filter(p => fold(p.codigo + ' ' + place(p)).includes(term))
    : peers;
  const index = matches.findIndex(p => p.id === id);
  const currentPage = Math.max(
    0,
    Math.min(
      page ?? Math.floor(index / PAGE_SIZE),
      Math.ceil(matches.length / PAGE_SIZE) - 1,
    ),
  );
  const start = currentPage * PAGE_SIZE;
  const editor = editing && !waiting && permissions.canEditAssets && (
    <EquipmentForm
      key={e.id}
      asset={e}
      close={closeEditor}
      apply={next => {
        update(next);
        loaded(d => d && { ...d, asset: next });
        closeEditor();
        if (historyOpen) markEdited(n => n + 1);
        onSaved?.();
        notify('Cambios guardados');
      }}
    />
  );
  const retired = ['INACTIVO', 'DADO DE BAJA'].includes(
    e.estatus?.toUpperCase() ?? '',
  );
  const label = (
    <span className={s.state} data-retired={retired}>
      {retired ? 'Dado de baja' : 'Vigente'}
    </span>
  );
  const building = <span className={s.building}>{e.propertyName}</span>;
  const nav = (
    <div className={s.nav}>
      <Link
        href={backHref}
        onNavigate={ev => {
          if (onReturn) {
            ev.preventDefault();
            onReturn();
          }
        }}>
        <ArrowLeft size={16} />
        {onReturn ? 'Volver al listado' : (report?.label ?? 'Activos')}
      </Link>
      {permissions.canEditAssets && (
        <button
          className={s.editAction}
          type="button"
          disabled={waiting}
          onClick={() => edit(true)}
          aria-haspopup="dialog">
          <Pencil size={14} />
          Editar activo
        </button>
      )}
      <button
        type="button"
        className={s.explore}
        aria-expanded={open}
        ref={toggle}
        aria-controls={panelId}
        onClick={() => setOpen(v => !v)}>
        {open ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
        {open ? 'Ocultar activos' : 'Mostrar activos'}
      </button>
      {index >= 0 && open && (
        <nav aria-label="Recorrer activos">
          <button
            aria-label="Activo anterior"
            disabled={index === 0 || (waiting && !error)}
            onClick={() => go(matches[index - 1].id)}>
            <ChevronLeft size={17} />
          </button>
          <span>
            {index + 1} de {matches.length}
          </span>
          <button
            aria-label="Activo siguiente"
            disabled={index === matches.length - 1 || (waiting && !error)}
            onClick={() => go(matches[index + 1].id)}>
            <ChevronRight size={17} />
          </button>
        </nav>
      )}
    </div>
  );
  return (
    <div className={s.root + ' asset-detail-page'}>
      {e.codigo && (
        <div className="asset-qr-label hidden">
          <QrPrintCard
            item={{ ...e, codigo: e.codigo }}
            showLogo={false}
            logoDataUrl={null}
            logoSize="normal"
            printLogoSize={0}
            logoRadius={0}
          />
        </div>
      )}
      {nav}
      <div className={s.workbench} data-focused={!open}>
        <aside
          id={panelId}
          aria-label="Activos del mismo tipo e inmueble"
          onKeyDown={event => {
            if (event.key === 'Escape' && !filter) {
              setOpen(false);
              toggle.current?.focus({ preventScroll: true });
            }
          }}
          className={s.rail}
          aria-hidden={!open}
          inert={!open}>
          <div className={s.directory}>
            {(open || peers.length > 0) && (
              <>
                <div className={s.find}>
                  <h2>
                    {asset.equipmentName}
                    {!loading && !unavailable && (
                      <small>
                        {filter ? matches.length + ' de ' : ''}
                        {peers.length}
                      </small>
                    )}
                  </h2>
                  <p className={s.scope}>{asset.propertyName}</p>
                  <label>
                    <Search size={16} />
                    <input
                      aria-label="Buscar activo"
                      placeholder="Código o ubicación"
                      type="search"
                      value={filter}
                      onChange={ev => {
                        query(ev.target.value);
                        setPage(null);
                      }}
                    />
                  </label>
                </div>
                <div ref={directory} className={s.list}>
                  {loading ? (
                    <RequestStatus>Cargando activos…</RequestStatus>
                  ) : unavailable ? (
                    <button onClick={retry}>Reintentar carga</button>
                  ) : (
                    !matches.length && (
                      <p className={s.empty}>Sin coincidencias</p>
                    )
                  )}
                  {matches.slice(start, start + PAGE_SIZE).map(p => (
                    <button
                      key={p.id}
                      aria-pressed={p.id === id}
                      onClick={() => go(p.id)}>
                      <span>
                        {p.codigo}
                        <small>{place(p)}</small>
                      </span>
                      <ChevronRight size={15} />
                    </button>
                  ))}
                </div>
                {matches.length > PAGE_SIZE && (
                  <div className={s.pages}>
                    <button
                      type="button"
                      aria-label="Página anterior"
                      disabled={!currentPage}
                      onClick={() => {
                        setPage(currentPage - 1);
                        directory.current?.scrollTo(0, 0);
                      }}>
                      <ChevronLeft size={16} />
                    </button>
                    <span>
                      {start + 1}–{Math.min(matches.length, start + PAGE_SIZE)}{' '}
                      de {matches.length}
                    </span>
                    <button
                      type="button"
                      aria-label="Página siguiente"
                      disabled={start + PAGE_SIZE >= matches.length}
                      onClick={() => {
                        setPage(currentPage + 1);
                        directory.current?.scrollTo(0, 0);
                      }}>
                      <ChevronRight size={16} />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </aside>
        <div className={s.content}>
          {error && (
            <div className={s.notice} role="alert">
              No se pudo abrir el activo.
              <button onClick={() => go(asset.id)}>
                Volver a {asset.codigo}
              </button>
            </div>
          )}
          {message && (
            <div role="status" className={s.notice}>
              <Check size={15} />
              {message}
            </div>
          )}
          <div
            className={s.stack}
            inert={waiting}
            aria-busy={waiting && !error}>
            <header className={s.hero}>
              {photo && (
                <div
                  aria-hidden
                  className={s.photo}
                  style={{ backgroundImage: 'url("' + photo + '")' }}
                />
              )}
              <div className={s.row}>
                {building}
                {label}
              </div>
              {head}
              {address}
              <Qr key={e.id} asset={e} />
            </header>
            <RelatedAsset
              key={'link-' + asset.id}
              asset={asset}
              event={waiting ? null : movement}
            />
            {components.length > 0 && (
              <section className={s.paper}>
                <h2>Último checklist por subcomponente</h2>
                {components.map(t => (
                  <ComponentResult
                    key={t.id}
                    target={t}
                    property={asset.id_property!}
                  />
                ))}
              </section>
            )}
            {(!components.length ||
              (checks !== undefined && checks?.length !== 0)) && (
              <Checks
                key={'checks-' + e.id}
                asset={e}
                checks={checks}
                parent={components.length > 0}
              />
            )}
            <section className={s.paper}>
              <div className={s.caption}>
                <h2>Ficha técnica</h2>
              </div>
              <Facts facts={specs(e)} />
              {typeOf(e) === 'TBELEC' || Array.isArray(detail(e).itgs) ? (
                <details className={s.parts}>
                  <summary>Detalle del tablero</summary>
                  <ElectricalPanelDetail data={e.equipment_detail} />
                </details>
              ) : (
                <Components asset={e} />
              )}
            </section>
            {plan}
            {admin && (
              <details
                key={'config-' + e.id}
                className={s.settings}
                onToggle={ev => {
                  const next = ev.currentTarget.open;
                  if (settings && !next) refresh(n => n + 1);
                  configure(next);
                }}>
                <summary>
                  {components.length
                    ? 'Administrar subcomponentes y excepciones'
                    : 'Configurar checklist y subcomponentes'}{' '}
                  <ChevronDown size={16} />
                </summary>
                {settings && (
                  <ChecklistComponents equipment={e} configurationOnly />
                )}
              </details>
            )}
            {admin && (
              <AssetHistory
                key={'history-' + e.id + '-' + e.updated_at}
                id={e.id}
                initialOpen={historyOpen}
                initialPage={
                  historyOpen ? (waiting ? undefined : activity?.journal) : null
                }
              />
            )}

            <div className={s.stamps}>
              <small>Creación · {date(e.created_at || e.created)}</small>
              <small>Última edición · {date(e.updated_at || e.updated)}</small>
              {(admin || (user?.role === 'AUDITOR' && !retired)) && (
                <Link
                  className={s.lifecycle}
                  href={{
                    pathname: '/admin/equipos',
                    query: { movimiento: e.id, buscar: e.codigo ?? '' },
                  }}>
                  {movement?.action === 'Baja programada'
                    ? 'Cancelar programación'
                    : retired
                      ? 'Reactivar'
                      : 'Dar de baja'}
                </Link>
              )}
            </div>
          </div>
        </div>
      </div>
      {editor}
    </div>
  );
}
function Facts({ facts }: { facts: Record<string, string> }) {
  return (
    <dl className={s.facts}>
      {Object.entries(facts).map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v || <small>Sin registrar</small>}</dd>
        </div>
      ))}
    </dl>
  );
}
function Components({ asset }: { asset: Asset }) {
  const d = detail(asset);
  return (
    <>
      {Object.entries({
        subcomponentes: 'Subcomponentes',
        itgs: 'Interruptores generales',
        componentes: 'Componentes del tablero',
      }).map(([key, name]) => {
        const rows = d[key];
        if (!Array.isArray(rows) || !rows.length) return null;
        return (
          <details className={s.parts} key={key}>
            <summary>
              {name} · {rows.length}
            </summary>
            {rows.map((r, i) => (
              <p key={i}>
                {[r.id, r.tipo, r.marca, r.modelo, r.ubicacion]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            ))}
          </details>
        );
      })}
    </>
  );
}
function Qr({ asset: e }: { asset: Asset }) {
  const [large, toggle] = useState(false);
  if (!e.codigo) return null;
  return (
    <>
      <button
        className={s.qr}
        aria-label={'Ampliar QR de ' + e.codigo}
        title="Ampliar QR"
        onClick={() => toggle(true)}
        aria-haspopup="dialog">
        <QRCode value={equipmentQr(e.id, e.codigo)} size={84} level="M" />
      </button>
      {large && <Zoom id={e.id} code={e.codigo} close={() => toggle(false)} />}
    </>
  );
}
function Zoom({ id, code, close }: { id: string; code: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={s.zoom}
      aria-label="Código QR"
      onCancel={close}>
      <div className={s.caption}>
        <h2>{code}</h2>
        <button onClick={close} aria-label="Cerrar">
          <X size={18} />
        </button>
      </div>
      <QRCode value={equipmentQr(id, code)} size={228} level="M" />
      <button
        className={s.primary}
        onClick={() => {
          ref.current?.close();
          close();
          window.print();
        }}>
        <Printer size={15} />
        Imprimir QR
      </button>
    </dialog>
  );
}
function ComponentResult({
  target,
  property,
}: {
  target: NonNullable<RecordSet['targets']>[number];
  property: string;
}) {
  const [latest, set] = useState<Inspection | null | 'error'>();
  useEffect(() => {
    const ctrl = new AbortController();
    listAdminChecklistResponses(
      getSupabaseClient(),
      {
        assetId: target.id,
        equipamentoId: target.id_equipamento,
        page: 1,
        pageSize: 1,
      },
      false,
      ctrl.signal,
    )
      .then(({ items }) => {
        if (!ctrl.signal.aborted) set(items[0] ?? null);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) set('error');
      });
    return () => ctrl.abort();
  }, [target.id, target.id_equipamento]);
  return (
    <div className={s.partResult}>
      <Link
        href={'/admin/equipos/' + target.id}
        className={s.partName}
        aria-label={'Ver ficha de ' + target.label + ' ' + target.codigo}>
        <b>
          {target.label}
          <ChevronRight size={14} />
        </b>
        <small>{target.codigo}</small>
      </Link>
      {latest && latest !== 'error' ? (
        <>
          <div>
            <span
              className={s.condition}
              data-state={
                latest.estado_operatividad === 'inoperativo'
                  ? 'off'
                  : latest.total_observed
                    ? 'warn'
                    : 'ok'
              }>
              {status(latest)}
            </span>
            <small>
              {date(latest.submitted_at)}
              {latest.user_created_name ? ' · ' + latest.user_created_name : ''}
            </small>
          </div>
          <Link
            href={'/admin/inmuebles/' + property + '/checklists/' + latest.id}
            className={s.readResult}
            target="_blank">
            <b>{percent(latest)}</b> Ver checklist <ArrowUpRight size={14} />
          </Link>
        </>
      ) : (
        <span className={s.noResult}>
          {latest === undefined
            ? <RequestStatus>Consultando…</RequestStatus>
            : latest === 'error'
              ? 'No se pudo consultar el resultado'
              : 'Sin checklist registrado'}
        </span>
      )}
    </div>
  );
}
function Checks({
  parent,
  asset,
  checks,
}: {
  asset: Asset;
  checks?: Inspection[] | null;
  parent: boolean;
}) {
  const latest = checks?.[0];
  const [expanded, expand] = useState<string>();
  const text = latest?.answers.find(
    a => !a.status_ok && a.observacion,
  )?.observacion;
  return (
    <section className={s.paper} aria-busy={checks === undefined}>
      <div className={s.caption}>
        <h2>
          {parent
            ? 'Último checklist del activo principal'
            : 'Último checklist'}
        </h2>
        {latest && (
          <Link
            className={s.visit}
            target="_blank"
            href={
              '/admin/inmuebles/' +
              asset.id_property +
              '/checklists/' +
              latest.id
            }>
            Ver checklist <ArrowUpRight size={15} />
          </Link>
        )}
      </div>
      {!latest ? (
        <p className={s.empty}>
          {checks === undefined
            ? <RequestStatus>Consultando…</RequestStatus>
            : checks
              ? 'Sin checklists registrados'
              : 'No se pudieron consultar los checklists.'}
        </p>
      ) : (
        <>
          <div className={s.focus}>
            <div
              className={s.ring}
              style={{
                background:
                  'conic-gradient(#079773 ' +
                  (getChecklistWeightedScore(latest).percent ?? 0) +
                  '%, #dcece7 0)',
              }}>
              <b>{percent(latest)}</b>
            </div>
            <div>
              <small>
                {[date(latest.submitted_at), latest.user_created_name]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
              <h3>{status(latest)}</h3>
              <div className={s.reviewMeta}>
                {!!latest.total_questions &&
                  latest.estado_operatividad !== 'stand_by' && (
                    <span>
                      {latest.total_ok ?? 0} de {latest.total_questions}{' '}
                      conformes
                    </span>
                  )}
                {!!latest.total_photos && (
                  <span>
                    <Camera size={14} />
                    {latest.total_photos}{' '}
                    {latest.total_photos === 1 ? 'foto' : 'fotos'}
                  </span>
                )}
              </div>
              {text && <p>{text}</p>}
            </div>
          </div>
          {checks && checks.length > 1 && (
            <div className={s.checks}>
              <h3>Checklists anteriores</h3>
              {checks.slice(1).map(r => {
                const open = expanded === r.id;
                const observations = [
                  ...new Set(
                    r.answers
                      .filter(a => !a.status_ok)
                      .map(a => a.observacion || a.pregunta),
                  ),
                ];
                return (
                  <div key={r.id} className={s.event}>
                    <button
                      onClick={() => expand(open ? undefined : r.id)}
                      aria-expanded={open}>
                      <span>
                        {date(r.submitted_at)}
                        <small>{r.user_created_name}</small>
                      </span>
                      <span
                        className={s.condition}
                        data-state={
                          r.estado_operatividad === 'inoperativo'
                            ? 'off'
                            : r.total_observed
                              ? 'warn'
                              : 'ok'
                        }>
                        {status(r)}
                      </span>
                      <b>{percent(r)}</b>
                      <ChevronDown size={15} />
                    </button>
                    {open && (
                      <div className={s.extra}>
                        {observations.map(t => (
                          <p key={t}>{t}</p>
                        ))}
                        <div className={s.caption}>
                          <span className={s.row}>
                            <Camera size={14} />
                            {r.total_photos ?? 0}
                          </span>
                          <Link
                            href={
                              '/admin/inmuebles/' +
                              asset.id_property +
                              '/checklists/' +
                              r.id
                            }
                            target="_blank">
                            Ver checklist <ArrowUpRight size={14} />
                          </Link>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}
