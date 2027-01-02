'use client';

import { LoadingPanel, RequestStatus } from '@/components/ui/request-status';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import Link, { useLinkStatus } from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';

import {
  EvidencePanel,
  PhotoViewer,
  type EvidencePhoto,
} from './checklist-evidence-gallery';
import {
  ReviewDetail,
  ReviewScore,
  ReviewHeader,
} from './checklist-review-detail';
import { RecordActivity } from './checklist-record-activity';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import {
  CHECKLIST_LOCATION_LABELS,
  CHECKLIST_LOCATION_REASONS,
  type ChecklistLocationEvidence,
} from '@/types/checklist-verification';
import { Alert } from '@/components/ui/alert';
import { sharedResponseReason } from '@/lib/checklist-response-reason';
import {
  checklistReturnSection,
  propertyChecklistHref,
} from '@/lib/property-checklist-routes';
import { getSupabaseClient } from '@/lib/supabase-browser';
import {
  getAdminChecklistResponseById,
  getPropertyChecklistResponseById,
} from '@/services/admin/checklist.service';
import type {
  AdminChecklistPhotoRef,
  AdminChecklistResponseRow,
} from '@/types/admin';
import {
  applicableWeightPercentages,
  getAnswerWeight,
  getChecklistWeightedScore,
} from '@/utils/checklist-score';
import { limaTimestamp } from '@/utils/date';
import { ArrowLeft } from 'lucide-react';
import { frequency } from './checklist-review';
import s from './checklist-response-detail.module.css';

function AdminChecklistResponseDetailContent() {
  const { propertyId, responseId } = useParams<{
    propertyId?: string;
    responseId: string;
  }>();
  const { user } = useAdminSession();
  const includeLocation = !!user?.is_active && user.role === 'SUPERADMIN';
  const searchParams = useSearchParams();
  const returnToParam = searchParams.get('returnTo');
  const propertyReturn = checklistReturnSection(returnToParam, propertyId);
  const assetReturn = returnToParam?.match(
    /^\/admin\/(?:equipos\/[\da-f-]{36}(?:\?(?:back|returnTo)=[^#]*)?|inmuebles\/[\da-f-]{36}\/especialidad\/[\da-f-]{36}\?equipmentId=[\da-f-]{36})$/i,
  );
  const fromOperation =
    /^\/admin\/inmuebles\/[\da-f-]{36}\?tab=operatividad(?:&cierre=\d{4}-\d{2}-\d{2}(?:&sistema=\d+)?)?$/i.test(
      returnToParam ?? '',
    );
  const vrfReturn = returnToParam?.match(
    /^\/admin\/equipos\/sistemas\?propertyId=([\da-f-]{36})&checklist=unidad&unidad=[\da-f-]{36}$/i,
  );
  const returnHref = propertyId
    ? (propertyReturn || vrfReturn?.[1] === propertyId) && returnToParam
      ? returnToParam
      : propertyChecklistHref(propertyId, 'historial')
    : returnToParam &&
        (fromOperation ||
          assetReturn ||
          propertyReturn ||
          /^\/admin\/checklist(?:\/respuestas)?(?:\?|$)/.test(returnToParam))
      ? returnToParam
      : returnToParam &&
          /^\/admin\/checklist\/(?:cumplimiento|extraordinarios)(?:\?|$)/.test(
            returnToParam,
          )
        ? returnToParam
        : '/admin/checklist/respuestas';

  return (
    <ResponseView
      key={[propertyId, responseId, includeLocation, user?.id].join('/')}
      propertyId={propertyId}
      responseId={responseId}
      includeLocation={includeLocation}
      returnHref={returnHref}
    />
  );
}

function ResponseView({
  propertyId,
  responseId,
  includeLocation,
  returnHref,
}: {
  propertyId?: string;
  responseId: string;
  includeLocation: boolean;
  returnHref: string;
}) {
  const [response, setResponse] = useState<AdminChecklistResponseRow | null>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let ignore = false;
    async function load() {
      try {
        const db = getSupabaseClient();
        const data = propertyId
          ? await getPropertyChecklistResponseById(
              db,
              propertyId,
              responseId,
              includeLocation,
            )
          : await getAdminChecklistResponseById(
              db,
              responseId,
              includeLocation,
            );
        if (!ignore) setResponse(data);
      } catch {
        if (!ignore) setFailed(true);
      }
    }
    void load();
    return () => {
      ignore = true;
    };
  }, [propertyId, responseId, includeLocation, attempt]);

  const reviewing = !!response && !failed;
  const building = response?.building_name?.trim();
  const useTitleCase =
    reviewing && building === building?.toLocaleUpperCase('es-PE');
  const navigation = (
    <div className={s.navigation}>
      <Link href={returnHref}>
        <ReturnIcon />
        {backLabel(returnHref)}
      </Link>
      {building && (
        <span data-capitalize={useTitleCase}>
          {useTitleCase ? building.toLocaleLowerCase('es-PE') : building}
        </span>
      )}
    </div>
  );
  return (
    <main className={s.page} data-review={reviewing}>
      {!reviewing && navigation}
      {failed ? (
        <Alert
          onRetry={() => {
            setFailed(false);
            setAttempt(n => n + 1);
          }}>
          No se pudo cargar el checklist.
        </Alert>
      ) : response ? (
        <Checklist
          navigation={navigation}
          response={response}
          includeLocation={includeLocation}
        />
      ) : (
        <p role="status" className={s.empty}>
          {response === null
            ? 'No se encontró el checklist.'
            : <RequestStatus centered>Cargando checklist…</RequestStatus>}
        </p>
      )}
    </main>
  );
}

export function AdminChecklistResponseDetailPage() {
  return (
    <Suspense
      fallback={
        <main className={s.page}>
          <LoadingPanel>Cargando checklist…</LoadingPanel>
        </main>
      }>
      <AdminChecklistResponseDetailContent />
    </Suspense>
  );
}

function ReturnIcon() {
  const { pending } = useLinkStatus();
  return <ArrowLeft size={16} aria-hidden data-pending={pending} />;
}

function backLabel(href: string) {
  if (href.startsWith('/admin/equipos/sistemas?'))
    return 'Volver al sistema VRV/VRF';
  const section = checklistReturnSection(href);
  if (section === 'cierres') return 'Volver al historial de cierres';
  if (section === 'resumen') return 'Volver al resumen';
  if (
    section === 'cumplimiento' ||
    href.startsWith('/admin/checklist/cumplimiento')
  )
    return 'Volver a Cumplimiento';
  if (
    section === 'extraordinarios' ||
    href.startsWith('/admin/checklist/extraordinarios')
  )
    return 'Volver a Inspecciones extraordinarias';
  if (href.includes('?tab=operatividad')) return 'Volver a Operatividad';
  if (href.startsWith('/admin/equipos/') || href.includes('/especialidad/'))
    return 'Volver al activo';
  return 'Volver a Respuestas';
}

function formatDuration(value: number | null) {
  if (value == null) return '—';
  return value < 60
    ? value + ' s'
    : Math.floor(value / 60) + ' min ' + (value % 60) + ' s';
}

function RecordDetails({
  response,
  includeLocation,
  outcome,
  navigation,
}: {
  response: AdminChecklistResponseRow;
  includeLocation: boolean;
  outcome: ReactNode;
  navigation: ReactNode;
}) {
  const verification = response.verification;
  const location = includeLocation ? verification?.location : null;
  const author = response.user_created_name?.trim();
  const anonymous =
    !author ||
    author === response.user_created ||
    /^[a-f0-9-]{36}$/i.test(author);
  const name = anonymous ? null : author;
  const identity = (
    <header>
      <h1>{response.equipo_codigo || 'Sin código'}</h1>
      <p>
        {[
          response.equipamento_nombre,
          frequency[response.frequency ?? ''] ??
            (response.frequency === 'EXTRAORDINARIA'
              ? 'Extraordinaria'
              : response.frequency),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
    </header>
  );
  const qr = verification?.qrScannedAt ? (
    <div>
      <dt>QR verificado</dt>
      <dd>
        {limaTimestamp(verification.qrScannedAt)}
        {verification.qrCode && !/^GEMA-[A-F0-9]{32}$/i.test(verification.qrCode) && ' · ' + verification.qrCode}
      </dd>
    </div>
  ) : null;
  const gps = location ? (
    <div>
      <dt>{CHECKLIST_LOCATION_LABELS[location.status]}</dt>
      <dd>{locationText(location)}</dd>
    </div>
  ) : null;
  return (
    <ReviewHeader
      navigation={navigation}
      identity={identity}
      outcome={outcome}
      name={name}
      submittedAt={response.submitted_at}
      qr={qr}
      location={gps}
      status={location?.status}
      details={
        <RecordActivity
          response={response}
          duration={formatDuration(response.duration_seconds)}
          qr={qr}
          location={gps}
          status={location?.status}
        />
      }
    />
  );
}

function locationText(location: ChecklistLocationEvidence) {
  return [
    location.capturedAt && limaTimestamp(location.capturedAt),
    typeof location.accuracyM === 'number' &&
      'Precisión ±' + location.accuracyM + ' m',
    typeof location.distanceM === 'number' &&
      'Distancia al inmueble ' + location.distanceM + ' m',
    location.reason && CHECKLIST_LOCATION_REASONS[location.reason],
  ]
    .filter(Boolean)
    .join(' · ');
}

function asPhoto(
  photo: AdminChecklistPhotoRef,
  label: string,
  caption?: string,
): EvidencePhoto {
  const url = photo.public_url || photo.publicUrl || photo.url;
  const valid =
    url && !url.includes('file_not_found') && /^https?:\/\//i.test(url);
  return { url: valid ? url : null, label, caption };
}

function Checklist({
  response,
  includeLocation,
  navigation,
}: {
  navigation: ReactNode;
  response: AdminChecklistResponseRow;
  includeLocation: boolean;
}) {
  const answers = response.answers;
  const observed = answers.filter(a => a.status_ok === false);
  const [selected, setSelected] = useState<number | null>(null);
  const down = response.estado_operatividad === 'inoperativo';
  const reserve = response.estado_operatividad === 'stand_by';
  const { percent } = getChecklistWeightedScore(response);
  const hasObservations = (response.total_observed ?? observed.length) > 0;
  const label = down
    ? 'Inoperativo'
    : reserve
      ? 'Stand by'
      : percent === null
        ? 'Sin evaluación'
        : hasObservations
          ? 'Operativo con observaciones'
          : 'Operativo';
  const tone = down
    ? 'down'
    : reserve
      ? 'reserve'
      : percent === null
        ? 'none'
        : hasObservations
          ? 'observed'
          : 'ok';

  const reason = sharedResponseReason(response);
  const unneeded = reserve && answers.every(a => a.status_ok === null);
  // Photo filters must not affect the weight of a question.
  const weights = applicableWeightPercentages(
    answers.map(a => ({ id: a.pregunta_id, weight: getAnswerWeight(a) })),
  );
  const photos = response.generalPhotos.map(photo =>
    asPhoto(photo, 'Foto general'),
  );
  const offsets = new Map<string, number>();
  for (const a of answers) {
    offsets.set(a.pregunta_id, photos.length);
    const number = a.orden != null ? 'Pregunta ' + a.orden : undefined;
    for (const photo of a.fotos ?? [])
      photos.push(
        asPhoto(
          photo,
          number ? number + ' · ' + a.pregunta : a.pregunta,
          number,
        ),
      );
  }

  const highlighted = observed.find(answer => answer.fotos?.length);
  const initialPhoto = highlighted
    ? (offsets.get(highlighted.pregunta_id) ?? 0)
    : 0;
  const [displayedPhoto, setDisplayedPhoto] = useState(initialPhoto);
  function showPhoto(index: number | null) {
    if (index !== null) setDisplayedPhoto(index);
    setSelected(index);
  }
  // Some older submissions repeat the same asset-level reason on every question.
  const repeatedReason =
    down &&
    reason !== null &&
    observed.length === answers.length &&
    !answers.some(a => a.fotos?.length);
  const gallery = photos.length > 0 && (
    <EvidencePanel
      photos={photos}
      open={showPhoto}
      index={displayedPhoto}
      setIndex={setDisplayedPhoto}
    />
  );
  const viewer = selected !== null && (
    <PhotoViewer photos={photos} index={selected} onSelect={showPhoto} />
  );
  return (
    <>
      <ReviewDetail
        response={response}
        record={
          <RecordDetails
            navigation={navigation}
            response={response}
            includeLocation={includeLocation}
            outcome={
              <ReviewScore label={label} tone={tone} percent={percent} />
            }
          />
        }
        gallery={gallery}
        weights={weights}
        offsets={offsets}
        reason={reason}
        optional={unneeded || repeatedReason}
        photo={displayedPhoto}
        selectPhoto={setDisplayedPhoto}
        openPhoto={showPhoto}
      />
      {viewer}
    </>
  );
}
