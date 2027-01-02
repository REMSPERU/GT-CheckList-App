'use client';

import { RequestStatus } from '@/components/ui/request-status';
import { useEffect, useState } from 'react';
import { getSupabaseClient } from '@/lib/supabase-browser';

interface Photo {
  path: string;
}
interface Visit {
  client_submission_id: string;
  submitted_at: string;
  room_name: string;
  asset_code: string;
  duplicate: boolean;
  outdated: boolean;
  author: { first_name: string | null; last_name: string | null } | null;
  answers: {
    pregunta_id: string;
    pregunta: string;
    status_ok: boolean;
    observacion: string | null;
    fotos: Photo[];
  }[];
  photos: Photo[];
}

function Photos({ photos }: { photos: Photo[] }) {
  return (
    <div className="flex flex-wrap gap-3">
      {photos.map(({ path }, index) => (
        <a
          className="font-bold text-emerald-800 underline"
          key={path}
          target="_blank"
          rel="noopener noreferrer"
          href={
            getSupabaseClient().storage.from('maintenance').getPublicUrl(path)
              .data.publicUrl
          }>
          Foto {index + 1}
        </a>
      ))}
    </div>
  );
}

export function RoomHistory({ roomId }: { roomId: string }) {
  const [page, setPage] = useState(0);
  const [visits, setVisits] = useState<Visit[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    async function load() {
      const { data, error } = await getSupabaseClient()
        .from('checklist_room_visits')
        .select(
          'client_submission_id,submitted_at,room_name,asset_code,duplicate,outdated,answers,photos,author:users(first_name,last_name)',
        )
        .eq('room_id', roomId)
        .order('submitted_at', { ascending: false })
        .order('client_submission_id')
        .range(page * 10, page * 10 + 10)
        .returns<Visit[]>();
      if (error) throw error;
      if (active) setVisits(data);
    }
    void load().catch(() => {
      if (active) setError(true);
    });
    return () => {
      active = false;
    };
  }, [roomId, page]);
  function go(n: number) {
    setVisits(null);
    setError(false);
    setPage(n);
  }
  if (error) return <p role="alert">No se pudieron cargar las respuestas.</p>;
  if (!visits) return <RequestStatus>Cargando respuestas…</RequestStatus>;
  return (
    <div className="mt-3 grid gap-3 rounded-xl bg-slate-50 p-4">
      {!visits.length && <p>Aún no hay respuestas.</p>}
      {visits.slice(0, 10).map(v => (
        <details key={v.client_submission_id}>
          <summary className="cursor-pointer font-semibold">
            {new Date(v.submitted_at).toLocaleString('es-PE', {
              timeZone: 'America/Lima',
            })}{' '}
            · {v.asset_code} ·{' '}
            {[v.author?.first_name, v.author?.last_name]
              .filter(Boolean)
              .join(' ') || 'Técnico'}
            {v.outdated ? (
              <span className="ml-2 text-amber-800">
                Configuración anterior · Sin contabilizar
              </span>
            ) : (
              v.duplicate && (
                <span className="ml-2 text-amber-800">
                  Duplicado · Sin contabilizar
                </span>
              )
            )}
          </summary>
          <div className="mt-2 grid gap-2 rounded-lg bg-white p-3">
            <strong>{v.room_name}</strong>
            <Photos photos={v.photos} />
            {v.answers.map(a => (
              <div
                key={a.pregunta_id}
                className="border-t border-slate-100 py-2">
                <strong
                  className={
                    a.status_ok ? 'text-emerald-800' : 'text-amber-800'
                  }>
                  {a.status_ok ? 'OK' : 'Observado'}
                </strong>{' '}
                · {a.pregunta}
                {a.observacion && <p>{a.observacion}</p>}
                <Photos photos={a.fotos} />
              </div>
            ))}
          </div>
        </details>
      ))}
      <div className="flex gap-3 font-bold text-emerald-900">
        {page > 0 && <button onClick={() => go(page - 1)}>Anterior</button>}
        {visits.length > 10 && (
          <button onClick={() => go(page + 1)}>Siguiente</button>
        )}
      </div>
    </div>
  );
}
