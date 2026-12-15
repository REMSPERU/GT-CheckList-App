'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';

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

const ChecklistCompliance = dynamic(() => import('./checklist-compliance'));
const ChecklistRooms = dynamic(() => import('./checklist-rooms'));
const ChecklistPropertyTemplateEditor = dynamic(() =>
  import('@/components/admin/checklist-property-template-editor').then(
    module => module.ChecklistPropertyTemplateEditor,
  ),
);
const PropertyChecklistExceptions = dynamic(() =>
  import('./property-checklist-exceptions').then(
    module => module.PropertyChecklistExceptions,
  ),
);
const AdminChecklistContent = dynamic(() =>
  import('@/components/admin/admin-checklist-workspace').then(
    module => module.AdminChecklistContent,
  ),
);
const ExtraordinaryChecklists = dynamic(() =>
  import('@/components/admin/extraordinary-checklists').then(
    module => module.ExtraordinaryChecklists,
  ),
);

interface PropertyChecklistWorkspaceProps {
  property: AdminPropertyRow;
  equipmentTypes: AdminEquipmentTypeRow[];
  assets: ChecklistAsset[];
  requestedSection: string | null;
  page: number;
  onPageChange: (page: number) => void;
}

export function PropertyChecklistWorkspace({
  property,
  equipmentTypes,
  assets,
  requestedSection,
  page,
  onPageChange,
}: PropertyChecklistWorkspaceProps) {
  const { user } = useAdminSession();
  const canManage =
    !!user?.is_active &&
    getGemaPermissions(user?.role ?? null).canScheduleChecklists;
  const settings = CHECKLIST_SETTINGS.find(
    section => section.id === requestedSection,
  );
  const activeSection = canManage
    ? (settings?.id ??
      PROPERTY_CHECKLIST_SECTIONS.find(s => s.id === requestedSection)?.id ??
      'historial')
    : 'historial';
  const linkStyle = (active: boolean) =>
    'rounded-lg px-4 py-2 text-sm font-bold transition-colors ' +
    (active
      ? 'bg-emerald-950 text-white'
      : 'text-slate-600 hover:bg-slate-100');
  return (
    <div className="grid min-w-0 gap-4">
      {canManage && (
        <nav
          aria-label="Gestión de checklists del inmueble"
          className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xs">
          {PROPERTY_CHECKLIST_SECTIONS.map(({ id, label }) => (
            <Link
              key={id}
              href={propertyChecklistHref(property.id, id)}
              scroll={false}
              aria-current={id === activeSection ? 'page' : undefined}
              className={linkStyle(id === activeSection)}>
              {label}
            </Link>
          ))}
          <Link
            href={propertyChecklistHref(
              property.id,
              settings?.id ?? 'plantillas',
            )}
            scroll={false}
            className={'sm:ml-auto ' + linkStyle(!!settings)}>
            Configuración
          </Link>
        </nav>
      )}
      {canManage && settings && (
        <nav
          aria-label="Configuración de checklists"
          className="flex flex-wrap gap-4 border-b border-slate-200 px-2">
          {CHECKLIST_SETTINGS.map(({ id, label }) => (
            <Link
              key={id}
              href={propertyChecklistHref(property.id, id)}
              scroll={false}
              aria-current={id === activeSection ? 'page' : undefined}
              className={
                'border-b-2 px-1 pb-2 text-sm font-semibold ' +
                (id === activeSection
                  ? 'border-emerald-700 text-emerald-900'
                  : 'border-transparent text-slate-500 hover:text-slate-900')
              }>
              {label}
            </Link>
          ))}
        </nav>
      )}
      {activeSection === 'cumplimiento' ? (
        <ChecklistCompliance key={property.id} propertyId={property.id} />
      ) : activeSection === 'plantillas' ? (
        <ChecklistPropertyTemplateEditor
          propertyId={property.id}
          propertyLabel={property.name}
          assets={assets}
          equipmentTypes={equipmentTypes}
        />
      ) : activeSection === 'entornos' ? (
        <ChecklistRooms
          key={property.id}
          propertyId={property.id}
          equipmentTypes={equipmentTypes}
        />
      ) : activeSection === 'excepciones' ? (
        <PropertyChecklistExceptions
          key={property.id}
          propertyId={property.id}
          assets={assets}
          equipmentTypes={equipmentTypes}
        />
      ) : activeSection === 'programaciones' ? (
        <AdminChecklistContent
          routeTab="schedule"
          property={property}
          assets={assets}
        />
      ) : activeSection === 'extraordinarios' ? (
        <ExtraordinaryChecklists propertyId={property.id} />
      ) : (
        <PropertyChecklists
          key={page}
          propertyId={property.id}
          buildingName={property.name}
          page={page}
          onPageChange={onPageChange}
        />
      )}
    </div>
  );
}
