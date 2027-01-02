'use client';

import { RequestStatus } from '@/components/ui/request-status';
import type { AdminEquipmentQrRow } from '@/types/admin';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { useSearchParams } from 'next/navigation';
import { startTransition, useState, useEffect } from 'react';
import Link from 'next/link';
import { Settings2, Printer, ArrowLeft } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { QrConfigModal } from '@/components/admin/qr/qr-config-modal';
import { QrFilterBar } from '@/components/admin/qr/qr-filter-bar';
import { QrPrintCard } from '@/components/admin/qr/qr-print-card';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { PrintPanel, type PrintSource } from '../_inventory/print-panel';
import { QrDesigns } from './qr-designs';
import { useAdminQr } from '@/hooks/admin/use-admin-qr';

export function PrintWorkspace({
  origin,
  onReturn,
}: {
  origin?: PrintSource | null;
  onReturn?: () => void;
}) {
  const params = useSearchParams();
  const { user } = useAdminSession();
  const canManage = user?.role === 'SUPERADMIN' || user?.role === 'AUDITOR';
  const picker =
    canManage && (origin !== undefined || params.get('origen') === 'activos');
  const [ids, preview] = useState<string[]>();
  if (!picker) return <Editor canManage={canManage} />;
  return (
    <>
      <div hidden={!!ids}>
        <PrintPanel
          origin={origin ?? null}
          onReturn={onReturn}
          preview={v => {
            preview(v);
            window.scrollTo(0, 0);
          }}
        />
      </div>
      {ids && (
        <Editor
          onReturn={onReturn}
          canManage={canManage}
          ids={ids}
          back={() => {
            preview(undefined);
            window.scrollTo(0, 0);
          }}
        />
      )}
    </>
  );
}
function Editor({
  onReturn,
  canManage,
  ids,
  back,
}: {
  onReturn?: () => void;
  canManage: boolean;
  ids?: string[];
  back?: () => void;
}) {
  const qr = useAdminQr();
  const selected = !!ids;
  const [batch, change] = useState(0);
  const [selection, set] = useState<{
    rows: (AdminEquipmentQrRow & { site?: string })[];
    total: number;
    batch: number;
    error?: string;
  }>();
  const chunk = 100;
  useEffect(() => {
    if (!ids) return;
    const ctrl = new AbortController();
    const subset = ids.slice(batch * chunk, (batch + 1) * chunk);
    const total = ids.length;
    async function read() {
      if (!subset.length) throw Error();
      const { data, error } = await getSupabaseClient()
        .from('equipos')
        .select(
          'id,codigo,estatus,ubicacion,detalle_ubicacion,equipamentos(nombre),properties!id_property!inner(name,is_active)',
        )
        .in('id', subset)
        .eq('properties.is_active', true)
        .order('codigo')
        .abortSignal(ctrl.signal);
      if (
        error ||
        data.length !== subset.length ||
        data.some(
          a =>
            !a.codigo ||
            ['INACTIVO', 'DADO DE BAJA'].includes(
              a.estatus?.trim().toUpperCase(),
            ),
        )
      )
        throw Error();
      const rows = data.map(a => ({
        ...a,
        site: [a.properties].flat()[0]?.name || 'Sin inmueble',
        equipmentName: [a.equipamentos].flat()[0]?.nombre || '',
      }));
      if (!ctrl.signal.aborted) set({ rows, batch, total });
    }
    read().catch(() => {
      if (!ctrl.signal.aborted)
        set({
          rows: [],
          batch,
          total: 0,
          error: 'Revisa tu selección de activos antes de imprimir.',
        });
    });
    return () => ctrl.abort();
  }, [batch, ids]);
  const loading = selected ? selection?.batch !== batch : qr.isLoading;
  const items = selected ? (loading ? [] : selection?.rows || []) : qr.items;
  const ready = selected || !!qr.propertyId;
  const [configOpen, setConfigOpen] = useState(false);

  if (canManage) {
    return (
      <QrDesigns
        onReturn={onReturn}
        qr={qr}
        items={items}
        back={back}
        selected={selected}
        error={selected ? selection?.error : qr.errorMessage}
        batch={batch}
        chunk={chunk}
        total={selection?.total ?? 0}
        move={change}
        loading={loading}
      />
    );
  }
  return (
    <main className="qr-print-page grid gap-5 px-6 pb-8 pt-6 lg:px-8">
      <header className="qr-print-controls flex flex-wrap items-end justify-between gap-5 border-b border-slate-200 pb-5">
        <div>
          <Link
            href="/admin/equipos"
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 no-underline hover:bg-slate-50">
            <ArrowLeft size={16} aria-hidden="true" /> Activos
          </Link>
          <h1 className="m-0 mt-4 text-3xl font-extrabold tracking-[-0.03em] text-slate-950">
            Imprimir códigos QR
          </h1>
          <p className="m-0 mt-1 max-w-[58ch] text-sm text-slate-500">
            Prepara etiquetas identificables para los activos seleccionados.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setConfigOpen(true)}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 shadow-sm hover:bg-slate-50">
            <Settings2 size={17} aria-hidden="true" /> Configurar
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            disabled={!ready || !items.length || loading}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#072e27] px-4 text-sm font-bold text-white shadow-sm hover:bg-[#05221d] disabled:cursor-not-allowed disabled:opacity-50">
            <Printer size={17} aria-hidden="true" /> Imprimir
          </button>
        </div>
      </header>

      {selected ? (
        <div className="qr-print-controls flex items-center gap-4 text-sm">
          <Link
            href="/admin/equipos/qr"
            className="font-semibold text-emerald-800">
            Elegir por inmueble
          </Link>
          {selection && selection.total > chunk && (
            <>
              <button
                disabled={!batch || loading}
                onClick={() => change(batch - 1)}>
                Anterior
              </button>
              <span>
                Etiquetas {batch * chunk + 1}–
                {Math.min((batch + 1) * chunk, selection.total)} de{' '}
                {selection.total}
              </span>
              <button
                disabled={loading || (batch + 1) * chunk >= selection.total}
                onClick={() => change(batch + 1)}>
                Siguiente
              </button>
            </>
          )}
        </div>
      ) : (
        <QrFilterBar
          search={qr.search}
          propertyId={qr.propertyId}
          systemId={qr.systemId}
          equipmentTypeId={qr.equipmentTypeId}
          tipo={qr.tipo}
          subtipo={qr.subtipo}
          properties={qr.properties}
          systems={qr.systems}
          equipmentTypes={qr.equipmentTypes}
          tipos={qr.tipos}
          subtipos={qr.subtipos}
          onSearchChange={qr.setSearch}
          onPropertyChange={qr.setPropertyId}
          onSystemChange={value => qr.changeScope(value, '')}
          onEquipmentTypeChange={value => qr.changeScope(qr.systemId, value)}
          onTipoChange={qr.setTipo}
          onSubtipoChange={qr.setSubtipo}
        />
      )}

      <Alert>{selected ? selection?.error || null : qr.errorMessage}</Alert>

      <section className="qr-print-controls flex min-h-12 items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-700 shadow-sm">
        <span>
          {!ready
            ? 'Selecciona un inmueble para generar sus QRs.'
            : loading
              ? <RequestStatus>Cargando QRs…</RequestStatus>
              : `${items.length} QRs listos para imprimir`}
        </span>
        {ready && items.length > 0 && (
          <span className="rounded-md bg-emerald-50 px-2 py-1 text-xs font-extrabold text-emerald-800">
            Listo
          </span>
        )}
      </section>

      <section
        className={`qr-print-grid qr-print-size-${qr.config.printSize} grid grid-cols-4 gap-3 max-[1100px]:grid-cols-3 max-[820px]:grid-cols-2 max-[520px]:grid-cols-1`}>
        {items.map(item => (
          <QrPrintCard
            key={item.id}
            item={item}
            showLogo={qr.config.showLogo}
            logoDataUrl={qr.config.logoDataUrl}
            logoSize={qr.config.logoSize}
            printLogoSize={qr.printLogoSize}
            logoRadius={qr.logoRadius}
          />
        ))}
      </section>

      <QrConfigModal
        open={configOpen}
        {...qr.config}
        onShowLogoChange={qr.setShowLogo}
        onLogoSizeChange={qr.setLogoSize}
        onLogoRadiusChange={qr.setLogoRadius}
        onPrintSizeChange={value =>
          startTransition(() => qr.setPrintSize(value))
        }
        onLogoChange={qr.handleLogoChange}
        onRemoveLogo={qr.removeLogo}
        onClose={() => setConfigOpen(false)}
      />
    </main>
  );
}
