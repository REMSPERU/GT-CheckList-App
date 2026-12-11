'use client';

import { useEffect, useState } from 'react';

import { AdminPagination } from '@/components/admin/admin-pagination';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { ChecklistResponsesTable } from '@/components/admin/checklist-responses-table';
import { Alert } from '@/components/ui/alert';
import { propertyChecklistHref } from '@/lib/property-checklist-routes';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { listAdminChecklistResponses } from '@/services/admin/checklist.service';
import type { AdminChecklistResponseRow, AdminPaginatedResult } from '@/types/admin';

const PAGE_SIZE = 20;

interface PropertyChecklistsProps {
  propertyId: string;
  buildingName: string;
  page: number;
  onPageChange: (page: number) => void;
}

export function PropertyChecklists({
  propertyId,
  buildingName,
  page,
  onPageChange,
}: PropertyChecklistsProps) {
  const { user } = useAdminSession();
  const includeLocation = !!user?.is_active && user.role === 'SUPERADMIN';
  const [result, setResult] =
    useState<AdminPaginatedResult<AdminChecklistResponseRow> | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;

    async function loadResponses() {
      try {
        const data = await listAdminChecklistResponses(getSupabaseClient(), {
          buildingName,
          page,
          pageSize: PAGE_SIZE,
        }, includeLocation);
        if (active) setResult(data);
      } catch (error) {
        if (active) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : 'No se pudieron cargar los checklists del inmueble.',
          );
        }
      }
    }

    void loadResponses();
    return () => {
      active = false;
    };
  }, [buildingName, page, attempt, includeLocation]);

  const total = result?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const returnTo = propertyChecklistHref(
    propertyId,
    'historial',
    page > 1 ? { checklistPage: String(page) } : undefined,
  );

  return (
    <section
      aria-labelledby="property-checklists-title"
      className="grid min-w-0 gap-4">
      <h2
        id="property-checklists-title"
        className="m-0 text-lg font-bold text-slate-900">
        Checklists realizados
      </h2>
      {errorMessage ? (
        <div className="grid justify-items-start gap-3">
          <Alert>{errorMessage}</Alert>
          <button
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-emerald-800 hover:bg-emerald-50"
            type="button"
            onClick={() => {
              setErrorMessage(null);
              setAttempt(current => current + 1);
            }}>
            Reintentar
          </button>
        </div>
      ) : (
        <ChecklistResponsesTable
          responses={result?.items ?? []}
          total={total}
          page={page}
          totalPages={totalPages}
          isLoading={!result}
          returnTo={returnTo}
          propertyId={propertyId}
          emptyMessage="Aún no hay checklists realizados en este inmueble."
          footer={
            result && (totalPages > 1 || page > 1) ? (
              <AdminPagination
                page={page}
                totalPages={totalPages}
                isLoading={false}
                setPage={onPageChange}
              />
            ) : null
          }
        />
      )}
    </section>
  );
}
