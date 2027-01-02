'use client';
import { notifyAssignmentChange } from '@/hooks/auth/use-admin-session';
import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { SearchableSelect } from '@/components/ui/select-field';
import { Button } from '@/components/ui/button';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { RequestStatus } from '@/components/ui/request-status';
import { fetchWithAuth } from '@/services/auth/auth.service';
type Assignment = { id: string; property_id: string };
type Site = { id: string; name: string };
export function AuditSites({ user, sites }: { user: string; sites: Site[] }) {
  const [rows, setRows] = useState<Assignment[]>();
  const [selected, choose] = useState('');
  const [remove, confirm] = useState<Assignment>();
  const [busy, setBusy] = useState(false);
  const [error, failed] = useState(false);
  const url = '/api/admin/users/audit-sites?user=' + user;
  useEffect(() => {
    let current = true;
    fetchWithAuth(url)
      .then(async r => {
        if (!r.ok) throw Error();
        const data = await r.json();
        if (current) setRows(data);
      })
      .catch(() => {
        if (current) failed(true);
      });
    return () => {
      current = false;
    };
  }, [url]);
  async function save(item?: Assignment) {
    setBusy(true);
    failed(false);
    try {
      const r = await fetchWithAuth(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          property: item?.property_id ?? selected,
          remove: item?.id ?? null,
        }),
      });
      if (!r.ok) throw Error();
      setRows(await r.json());
      notifyAssignmentChange();
      choose('');
    } catch {
      failed(true);
    } finally {
      setBusy(false);
      confirm(undefined);
    }
  }
  const name = (id: string) =>
    sites.find(p => p.id === id)?.name ?? 'Inmueble inactivo';
  return (
    <section className="grid gap-3 px-4 py-4 sm:px-5">
      <h3 className="m-0 text-sm font-semibold text-slate-900">
        Perfil adicional · Auditor
      </h3>
      {!rows && !error && <RequestStatus>Cargando inmuebles…</RequestStatus>}
      {rows && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-36 flex-1">
              <SearchableSelect
                value={selected}
                ariaLabel="Asignar como auditor"
                placeholder="Buscar inmueble"
                onChange={choose}
                disabled={busy}
                options={sites
                  .filter(p => !rows.some(r => r.property_id === p.id))
                  .map(p => ({ label: p.name, value: p.id }))}
              />
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={!selected || busy}
              onClick={() => save()}>
              Asignar como auditor
            </Button>
          </div>
          {rows.map(r => (
            <div
              key={r.id}
              className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2 text-sm">
              <span>{name(r.property_id)}</span>
              <button
                type="button"
                className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-700"
                aria-label={'Quitar de auditor en ' + name(r.property_id)}
                onClick={() => confirm(r)}
                disabled={busy}>
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </>
      )}
      {error && (
        <p role="alert">
          No se pudo actualizar la lista. Vuelve a abrir la cuenta.
        </p>
      )}
      <ConfirmationDialog
        open={!!remove}
        title="¿Quitar asignación de auditor?"
        description={remove ? name(remove.property_id) : ''}
        confirmLabel="Quitar"
        cancelLabel="Cancelar"
        variant="danger"
        onCancel={() => confirm(undefined)}
        isLoading={busy}
        onConfirm={() => save(remove)}
      />
    </section>
  );
}
