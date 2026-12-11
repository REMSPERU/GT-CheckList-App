'use client';

import { useEffect, useState } from 'react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { formatDateTime } from '@/utils/date';

interface QrAlert {
  id: string;
  reported_at: string;
  equipos: { codigo: string; properties: { name: string } | null } | null;
}

export function ChecklistQrAlerts() {
  const { user } = useAdminSession();
  const [rows, setRows] = useState<QrAlert[]>([]);
  const [error, setError] = useState('');
  const [version, reload] = useState(0);
  const role = user?.role;
  const enabled =
    role === 'SUPERADMIN' || role === 'AUDITOR' || role === 'SUPERVISOR';
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const load = async () => {
      const result = await getSupabaseClient()
        .from('checklist_qr_reports')
        .select('id,reported_at,equipos(codigo,properties(name))')
        .eq('resolved', false)
        .order('reported_at', { ascending: false })
        .limit(50)
        .returns<QrAlert[]>();
      if (active) {
        setRows(result.data ?? []);
        setError(
          result.error ? 'No se pudieron cargar las alertas de QR.' : '',
        );
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [enabled, user?.id, version]);
  if (!enabled || (!rows.length && !error)) return null;
  const resolve = async (id: string) => {
    const result = await getSupabaseClient()
      .from('checklist_qr_reports')
      .update({ resolved: true })
      .eq('id', id)
      .select('id')
      .single();
    if (result.error) setError('No se pudo cerrar la alerta.');
    else reload(value => value + 1);
  };
  return (
    <section className="rounded-xl border border-amber-200 bg-white p-4">
      <h2 className="text-sm font-bold">Alertas de etiquetas QR</h2>
      {error && (
        <button type="button" onClick={() => reload(value => value + 1)}>
          {error} Reintentar
        </button>
      )}
      <ul className="divide-y divide-slate-100">
        {rows.map(row => (
          <li
            key={row.id}
            className="flex items-center justify-between gap-3 py-2 text-sm">
            <span>
              <strong>{row.equipos?.codigo}</strong> ·{' '}
              {row.equipos?.properties?.name} ·{' '}
              {formatDateTime(row.reported_at)}
            </span>
            {role !== 'AUDITOR' && (
              <button
                className="font-semibold text-teal-800"
                onClick={() => void resolve(row.id)}>
                Marcar resuelta
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
