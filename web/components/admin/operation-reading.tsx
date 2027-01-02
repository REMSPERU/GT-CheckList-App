'use client';

import { RequestStatus } from '@/components/ui/request-status';
import { useEffect, useState } from 'react';
import Image from 'next/image';
import { ViewChecklistLink } from './view-checklist-link';
import type { ClosureReading } from '@/lib/hvac-services';
import type {
  AdminChecklistAnswerItem,
  AdminChecklistPhotoRef,
} from '@/types/admin';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { operationHref } from '@/lib/property-checklist-routes';
import { limaTimestamp } from '@/utils/date';
import {
  applicableWeightPercentages,
  getAnswerWeight,
} from '@/utils/checklist-score';
import { percent } from './property-metrics';

interface Evidence {
  evidencia_general_fotos: AdminChecklistPhotoRef[] | null;
  respuestas_json: {
    resumen?: {
      comentario_operatividad?: string | null;
      estado_operatividad?: string | null;
    };
    respuestas?: AdminChecklistAnswerItem[];
  } | null;
}

function photoUrl(photo: AdminChecklistPhotoRef) {
  const url = photo.public_url || photo.publicUrl || photo.url;
  if (!url || url.includes('file_not_found')) return null;
  try {
    const target = new URL(url);
    const db = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!);
    return target.origin === db.origin &&
      target.pathname.startsWith('/storage/v1/object/')
      ? target.href
      : null;
  } catch {
    return null;
  }
}

export function OperationReading({
  reading,
  compact = false,
  systemNumber,
  day,
  propertyId,
  component,
}: {
  reading: ClosureReading;
  compact?: boolean;
  systemNumber?: number;
  day: string;
  propertyId: string;
  component: boolean;
}) {
  const [data, setData] = useState<Evidence | null>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    async function fetchEvidence() {
      try {
        const { data, error } = await getSupabaseClient()
          .from('checklist_response')
          .select('evidencia_general_fotos,respuestas_json')
          .eq('id', reading.response)
          .maybeSingle();
        if (error) throw error;
        if (active) setData(data);
      } catch {
        if (active) setData(null);
      }
    }
    void fetchEvidence();
    return () => {
      active = false;
    };
  }, [reading.response, retry]);
  const answers = data?.respuestas_json?.respuestas ?? [];
  const summary = data?.respuestas_json?.resumen;
  const inoperative = summary?.estado_operatividad === 'inoperativo';
  const reserve = summary?.estado_operatividad === 'stand_by';
  // La app copia el motivo general en cada pregunta cuando el activo no funciona.
  const repeated = /^Equipo inoperativo(?:\s*:\s*|$)/i;
  const note =
    summary?.comentario_operatividad?.trim() ||
    (inoperative
      ? answers
          .find(
            a =>
              a.observacion?.trim().match(repeated) &&
              a.observacion.trim().replace(repeated, ''),
          )
          ?.observacion?.trim()
          .replace(repeated, '')
      : undefined);
  const observed = answers.filter(
    a =>
      a.status_ok === false &&
      !reserve &&
      (!inoperative ||
        (a.observacion?.trim() &&
          !repeated.test(a.observacion.trim()) &&
          a.observacion.trim() !== note)),
  );
  const weights = applicableWeightPercentages(
    answers.map(a => ({ id: a.pregunta_id, weight: getAnswerWeight(a) })),
  );
  const photos = [
    ...new Set(
      [
        ...answers.flatMap(a => a.fotos ?? []),
        ...(data?.evidencia_general_fotos ?? []),
      ]
        .map(photoUrl)
        .filter((s): s is string => !!s),
    ),
  ];
  const back =
    operationHref(propertyId) +
    '&cierre=' +
    day +
    (systemNumber ? '&sistema=' + systemNumber : '');
  return (
    <article className="grid gap-3 py-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-slate-600">
          {component && (
            <strong>
              {reading.code} · {percent(reading.score)} ·{' '}
            </strong>
          )}
          Checklist del {limaTimestamp(reading.submitted)}
        </p>
        <ViewChecklistLink
          href={
            '/admin/checklist/' +
            reading.response +
            '?returnTo=' +
            encodeURIComponent(back)
          }
        />
      </div>
      {data === undefined ? (
        <RequestStatus>Cargando observaciones…</RequestStatus>
      ) : data === null ? (
        <p>
          No se pudo consultar la respuesta.{' '}
          <button
            type="button"
            className="font-semibold text-emerald-800 hover:underline"
            onClick={() => {
              setData(undefined);
              setRetry(n => n + 1);
            }}>
            Reintentar
          </button>
        </p>
      ) : (
        <>
          {reserve && (
            <p className="font-medium text-slate-700">
              Activo de respaldo disponible. Aporta el 100 % sin completar las
              preguntas.
            </p>
          )}
          {inoperative && !note && !observed.length && (
            <p className="text-slate-600">
              Sin motivo de inoperatividad registrado.
            </p>
          )}
          {note && (
            <div
              className={
                inoperative
                  ? 'order-first rounded-lg bg-red-50 p-4 text-red-950'
                  : undefined
              }>
              <p className="text-xs text-slate-600">
                {inoperative
                  ? 'Motivo de inoperatividad'
                  : 'Observación del técnico'}
              </p>
              <p className="mt-1 font-semibold wrap-anywhere">{note}</p>
            </div>
          )}
          {compact && observed.length > 1 ? (
            <details>
              <summary>{observed.length} preguntas observadas</summary>
              <ul className="mt-2 divide-y divide-slate-200">
                {observed.map(a => (
                  <li className="py-2 wrap-anywhere" key={a.pregunta_id}>
                    {a.pregunta}
                    {!inoperative &&
                      weights.has(a.pregunta_id) &&
                      ' · ' + percent(weights.get(a.pregunta_id))}
                    {a.observacion &&
                      a.observacion
                        .trim()
                        .replace(/^Equipo inoperativo:\s*/i, '') !==
                        note?.trim() && (
                        <p className="mt-1 font-semibold">{a.observacion}</p>
                      )}
                  </li>
                ))}
              </ul>
            </details>
          ) : (
            observed.map(a => (
              <div key={a.pregunta_id} className="grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="text-xs text-slate-600">
                    Observación del técnico
                  </p>
                  <p className="mt-1 font-semibold wrap-anywhere">
                    {a.observacion || 'Sin comentario'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-600">
                    Pregunta observada
                    {!inoperative &&
                      weights.has(a.pregunta_id) &&
                      ' · ' + percent(weights.get(a.pregunta_id))}
                  </p>
                  <p className="mt-1 wrap-anywhere">{a.pregunta}</p>
                </div>
              </div>
            ))
          )}
          {!reserve && !inoperative && !note && !observed.length && (
            <p className="text-slate-600">
              {reading.score === 100 &&
              answers.length > 0 &&
              answers.every(a => a.status_ok === true)
                ? 'Todas las verificaciones aplicables están conformes.'
                : 'Sin comentarios registrados.'}
            </p>
          )}
          {photos.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {photos.map((url, i) => (
                <a
                  key={url}
                  href={url}
                  className="overflow-hidden rounded-lg border border-slate-200 hover:border-emerald-700"
                  target="_blank"
                  rel="noreferrer">
                  <Image
                    unoptimized
                    width={96}
                    height={64}
                    className="h-16 w-24 object-cover"
                    alt={'Evidencia ' + (i + 1)}
                    src={url}
                    loading="lazy"
                  />
                </a>
              ))}
            </div>
          )}
        </>
      )}
    </article>
  );
}
