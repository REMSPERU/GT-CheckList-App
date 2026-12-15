'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';

import type { ChecklistAsset } from '@/lib/checklist-components';
import { PropertyChecklists } from '@/components/admin/property-checklists';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import {
  PROPERTY_CHECKLIST_SECTIONS,
  propertyChecklistHref,
} from '@/lib/property-checklist-routes';
import type { AdminEquipmentTypeRow, AdminPropertyRow } from '@/types/admin';
import { getGemaPermissions } from '../../../types/gema-role';

const ChecklistCompliance = dynamic(() => import('./checklist-compliance'));
const ChecklistRooms = dynamic(() => import('./checklist-rooms'));
const ChecklistWeights = dynamic(() => import('./checklist-weights'));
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
  const canManage = getGemaPermissions(
    user?.role ?? null,
  ).canScheduleChecklists;
  const sections = PROPERTY_CHECKLIST_SECTIONS.filter(
    section =>
      !['cumplimiento', 'excepciones', 'entornos', 'ponderaciones'].includes(section.id) ||
      (user?.is_active && user.role === 'SUPERADMIN'),
  );
  const activeSection = canManage
    ? (sections.find(({ id }) => id === requestedSection)?.id ?? 'historial')
    : 'historial';

  return (
    <div className="grid min-w-0 gap-4">
      {canManage ? (
        <nav
          aria-label="Gestión de checklists del inmueble"
          className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
          {sections.map(({ id, label }) => {
            const active = id === activeSection;
            return (
              <Link
                key={id}
                href={propertyChecklistHref(property.id, id)}
                scroll={false}
                aria-current={active ? 'page' : undefined}
                className={`rounded-lg px-4 py-2.5 text-sm font-bold ${
                  active
                    ? 'bg-emerald-950 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}>
                {label}
              </Link>
            );
          })}
        </nav>
      ) : null}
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
      ) : activeSection === 'ponderaciones' ? (
        <ChecklistWeights
          key={property.id}
          propertyId={property.id}
          propertyName={property.name}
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
