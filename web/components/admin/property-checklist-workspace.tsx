'use client';

import { LoadingPanel } from '@/components/ui/request-status';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import styles from './checklist-review.module.css';
import operation from './operation-history.module.css';

import type { ChecklistAsset } from '@/lib/checklist-components';
import { PropertyChecklists } from '@/components/admin/property-checklists';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import {
  PROPERTY_CHECKLIST_SECTIONS,
  CHECKLIST_SETTINGS,
  propertyChecklistHref,
} from '@/lib/property-checklist-routes';
import type { AdminEquipmentTypeRow, AdminPropertyRow } from '@/types/admin';
import { getGemaPermissions } from '../../../types/gema-role';

const ChecklistOverview = dynamic(() => import('./checklist-overview'), {
  loading: () => <LoadingPanel variant="chart">Cargando resumen…</LoadingPanel>,
});
const ChecklistSettings = dynamic(() => import('./checklist-settings'), {
  loading: () => <LoadingPanel>Cargando configuración…</LoadingPanel>,
});
const PropertySchedules = dynamic(() => import('./property-schedules'), {
  loading: () => <LoadingPanel>Cargando programaciones…</LoadingPanel>,
});
const ChecklistHistory = dynamic(() => import('./checklist-history'), {
  loading: () => <LoadingPanel variant="chart">Cargando cierres…</LoadingPanel>,
});
const ExtraordinaryChecklists = dynamic(
  () => import('./extraordinary-checklists'),
  { loading: () => <LoadingPanel>Cargando inspecciones…</LoadingPanel> },
);

interface PropertyChecklistWorkspaceProps {
  property: AdminPropertyRow;
  equipmentTypes: AdminEquipmentTypeRow[];
  assets: ChecklistAsset[];
  requestedSection: string | null;
  page: number;
}

export function PropertyChecklistWorkspace({
  property,
  equipmentTypes,
  assets,
  requestedSection,
  page,
}: PropertyChecklistWorkspaceProps) {
  const { user } = useAdminSession();
  const canManage =
    !!user?.is_active &&
    getGemaPermissions(user?.role ?? null).canScheduleChecklists;
  const settings = CHECKLIST_SETTINGS.find(
    section => section.id === requestedSection,
  );
  const params = useSearchParams();
  const section = PROPERTY_CHECKLIST_SECTIONS.find(
    s => s.id === requestedSection,
  );
  // Older links to a responses page only specified checklistPage.
  const activeSection = !canManage
    ? 'historial'
    : requestedSection === 'cumplimiento'
      ? 'cumplimiento'
      : (settings?.id ??
        section?.id ??
        (params.has('checklistPage') ? 'historial' : 'resumen'));
  const inReport = activeSection === 'cumplimiento';
  const historyParams: Record<string, string> = {};
  if (inReport || activeSection === 'resumen' || activeSection === 'cierres') {
    for (const key of [
      'desde',
      'hasta',
      'fila',
      'pagCierres',
      'especialidadCierre',
      'tipoCierre',
    ]) {
      const value = params.get(key);
      if (value) historyParams[key] = value;
    }
  }
  return (
    <div className="grid min-w-0 gap-4">
      {canManage && (
        <nav
          className={operation.tabs + ' ' + styles.tabs}
          aria-label="Gestión de checklists del inmueble">
          {PROPERTY_CHECKLIST_SECTIONS.map(({ id, label }) => (
            <Link
              key={id}
              scroll={false}
              aria-current={
                activeSection === id || (inReport && id === 'resumen')
                  ? 'page'
                  : undefined
              }
              href={propertyChecklistHref(
                property.id,
                id,
                id === 'cierres' ? historyParams : undefined,
              )}>
              {label}
            </Link>
          ))}
          <Link
            href={propertyChecklistHref(
              property.id,
              settings?.id ?? 'plantillas',
            )}
            scroll={false}
            aria-current={settings ? 'page' : undefined}>
            Configuración
          </Link>
        </nav>
      )}
      {activeSection === 'resumen' || inReport ? (
        <ChecklistOverview
          propertyId={property.id}
          showAssets={inReport}
          key={property.id}
        />
      ) : activeSection === 'cierres' ? (
        <ChecklistHistory propertyId={property.id} key={property.id} />
      ) : canManage && settings ? (
        <ChecklistSettings
          key={property.id}
          property={property}
          assets={assets}
          equipmentTypes={equipmentTypes}
          section={activeSection}
        />
      ) : activeSection === 'programaciones' ? (
        <PropertySchedules
          key={property.id}
          property={property}
          assets={assets}
        />
      ) : activeSection === 'extraordinarios' ? (
        <ExtraordinaryChecklists
          key={property.id}
          propertyId={property.id}
          assets={assets}
          types={equipmentTypes}
        />
      ) : (
        <PropertyChecklists
          key={[property.id, user?.id, user?.role, user?.is_active].join(':')}
          property={property}
          page={page}
        />
      )}
    </div>
  );
}
