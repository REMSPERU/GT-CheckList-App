'use client';

import { EditorActions } from '@/components/ui/editor-actions';
import { usePropertyDetail } from './use-property-detail';

import { AdminModal } from '@/components/ui/admin-modal';

import style from './property-information.module.css';
import { PropertyFields } from '@/components/admin/property-fields';
import { LoadingPanel } from '@/components/ui/request-status';
import { PropertyCover } from '@/components/admin/property-cover';
import { Suspense } from 'react';
import { BackLink } from '@/components/ui/back-link';
import { PropertyHeader } from '@/components/admin/property-header';
import { EquipmentDetailLoading } from '@/components/admin/equipment-detail/loading';
import { usePathname, useSearchParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import { CheckCircle2, AlertCircle } from 'lucide-react';

const PropertyChecklistWorkspace = dynamic(
  () =>
    import('@/components/admin/property-checklist-workspace').then(
      module => module.PropertyChecklistWorkspace,
    ),
  { loading: () => <LoadingPanel>Cargando checklists…</LoadingPanel> },
);
const InventoryUnits = dynamic(() => import('./inventory-units'), {
  loading: () => <LoadingPanel>Cargando activos…</LoadingPanel>,
});
const AssetDetail = dynamic(
  () =>
    import('@/components/admin/equipment-detail-view').then(
      m => m.EquipmentDetailView,
    ),
  { loading: EquipmentDetailLoading },
);
const PropertyInventory = dynamic(() => import('./property-inventory'));
const PropertyOperation = dynamic(
  () => import('@/components/admin/property-operation'),
  {
    loading: () => (
      <LoadingPanel variant="chart">Cargando operatividad…</LoadingPanel>
    ),
  },
);

const PropertyInformation = dynamic(() => import('./property-information'), {
  loading: () => <LoadingPanel>Cargando ficha…</LoadingPanel>,
});

function PropertyDetailContent() {
  const {
    navigation: {
      searchParams,
      metricHost,
      setMetricHost,
      inventoryGroup,
      canManage,
      canViewInformation,
      legacyWeights,
      activeTab,
      checklistPage,
      setQueryParams,
    },
    inventory: {
      property,
      equipmentTypes,
      equipos,
      loadingAssets,
      assetError,
      isLoading,
      errorMessage,
      roots,
      systemsWithCounts,
    },
    photos: {
      imagePreview,
      setSelectedEqType,
      uploadingTypeId,
      eqFileInputRef,
      chooseFile,
      handleRemoveImage,
    },
    activation: {
      isStatusModalOpen,
      setIsStatusModalOpen,
      statusAction,
      statusError,
      setStatusAction,
    },
    form: {
      saved,
      isSaving,
      editError,
      setEditError,
      isEditing,
      setIsEditing,
      editName,
      setEditName,
      editCode,
      setEditCode,
      editCity,
      setEditCity,
      editAddress,
      setEditAddress,
      editFloor,
      setEditFloor,
      editBasement,
      setEditBasement,
      handleCancelEdit,
      handleEditSubmit,
      handleToggleStatus,
      handleEqFileChange,
    },
  } = usePropertyDetail();
  if (isLoading || loadingAssets) {
    return (
      <main className="grid min-w-0 gap-4 px-8 pb-8 pt-4 max-[640px]:px-[14px]">
        <div className="flex h-12 items-center">
          <div className="h-6 w-32 animate-pulse rounded bg-slate-200" />
        </div>
        <div
          aria-hidden="true"
          className="flex h-[234px] flex-col justify-center gap-4 rounded-xl bg-[#e6eeef] px-8">
          <span className="h-3 w-12 rounded bg-[#d1dfe1]" />
          <span className="h-7 w-2/3 max-w-md rounded-md bg-[#d1dfe1]" />
          <span className="h-3 w-1/2 max-w-xs rounded bg-[#d1dfe1]" />
        </div>
        <LoadingPanel
          variant={
            activeTab === 'systems'
              ? 'cards'
              : activeTab === 'operatividad'
                ? 'chart'
                : 'rows'
          }>
          Cargando inmueble…
        </LoadingPanel>
      </main>
    );
  }

  if (assetError || errorMessage || !property) {
    return (
      <main className="grid gap-4 px-8 pb-8 pt-4 max-[640px]:px-[14px]">
        <header className="flex h-12 items-center">
          <BackLink href="/admin/inmuebles" label="Inmuebles" />
        </header>
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-red-800 flex flex-col items-center gap-2">
          <AlertCircle className="h-8 w-8 text-red-600" />
          <strong>⚠️ Error:</strong>{' '}
          {assetError || errorMessage || 'No se pudo cargar el inmueble'}
        </div>
      </main>
    );
  }

  return (
    <main className="grid min-w-0 gap-4 px-8 pb-8 pt-4 max-[640px]:px-[14px]">
      <PropertyHeader
        key={'header:' + property.id}
        property={property}
        tab={activeTab}
        total={roots.length}
        systems={systemsWithCounts.filter(s => s.id !== 'uncategorized').length}
        host={setMetricHost}
        changeTab={tab => {
          setQueryParams({ tab });
          setIsEditing(false);
        }}
      />

      {saved && (
        <p
          role="status"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-lg border border-emerald-200 bg-white px-4 py-3 text-sm text-emerald-900 shadow-md">
          <CheckCircle2 size={16} />
          Cambios guardados
        </p>
      )}
      {/* Tab Panels */}
      {activeTab === 'systems' ? (
        inventoryGroup ? (
          <InventoryUnits
            key={property.id + inventoryGroup}
            groups={systemsWithCounts}
            id={property.id}
            typeId={inventoryGroup}
            catalog={equipmentTypes}
          />
        ) : (
          <PropertyInventory
            key={property.id}
            initialSpecialty={searchParams.get('especialidad') ?? undefined}
            groups={systemsWithCounts}
            types={equipmentTypes}
            rows={roots}
            property={property}
            canManage={canManage}
            uploading={uploadingTypeId}
            changeImage={type => {
              setSelectedEqType(type);
              eqFileInputRef.current?.click();
            }}
          />
        )
      ) : activeTab === 'operatividad' ? (
        <PropertyOperation
          key={
            property.id +
            ':' +
            (legacyWeights ? 'ponderaciones' : searchParams.get('section'))
          }
          property={property}
          metricHost={metricHost}
          day={canManage ? searchParams.get('cierre') : null}
          canManage={canManage}
          section={
            legacyWeights ? 'ponderaciones' : searchParams.get('section')
          }
        />
      ) : activeTab === 'checklists' ? (
        <PropertyChecklistWorkspace
          key={property.id}
          property={property}
          equipmentTypes={equipmentTypes}
          assets={equipos}
          requestedSection={searchParams.get('checklistSection')}
          page={checklistPage}
        />
      ) : canViewInformation ? (
        <PropertyInformation
          manage={canManage}
          key={property.id}
          property={property}
          edit={() => {
            setEditError('');
            setIsEditing(true);
          }}
          status={() => {
            setStatusAction(
              property.is_active === false ? 'activate' : 'deactivate',
            );
            setIsStatusModalOpen(true);
          }}
        />
      ) : (
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <>
            {/* Left detail card */}
            <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              {/* Section Header */}
              <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-5">
                <div>
                  <h2 className="m-0 text-base font-black text-slate-950">
                    Datos Generales
                  </h2>
                  <p className="m-0 mt-0.5 text-xs text-slate-500 font-semibold">
                    Ficha técnica del inmueble
                  </p>
                </div>
              </div>

              {/* Information grid list */}
              <div className="grid grid-cols-2 gap-x-6 gap-y-5 max-[480px]:grid-cols-1">
                <div>
                  <span className="block text-[10px] font-black uppercase tracking-widest text-slate-400">
                    Nombre del Inmueble
                  </span>
                  <strong className="mt-1 block text-sm font-semibold text-slate-900 leading-normal">
                    {property.name}
                  </strong>
                </div>

                <div>
                  <span className="block text-[10px] font-black uppercase tracking-widest text-slate-400">
                    Código Interno
                  </span>
                  <strong className="mt-1 block text-sm font-semibold text-slate-900 leading-normal">
                    {property.code || (
                      <span className="text-slate-400 font-medium italic">
                        No especificado
                      </span>
                    )}
                  </strong>
                </div>

                <div>
                  <span className="block text-[10px] font-black uppercase tracking-widest text-slate-400">
                    Ciudad
                  </span>
                  <strong className="mt-1 block text-sm font-semibold text-slate-900 leading-normal">
                    {property.city || (
                      <span className="text-slate-400 font-medium italic">
                        No especificada
                      </span>
                    )}
                  </strong>
                </div>

                <div>
                  <span className="block text-[10px] font-black uppercase tracking-widest text-slate-400">
                    Dirección
                  </span>
                  <strong className="mt-1 block text-sm font-semibold text-slate-900 leading-normal">
                    {property.address || (
                      <span className="text-slate-400 font-medium italic">
                        No especificada
                      </span>
                    )}
                  </strong>
                </div>

                <div>
                  <span className="block text-[10px] font-black uppercase tracking-widest text-slate-400">
                    Número de Pisos
                  </span>
                  <strong className="mt-1 block text-sm font-semibold text-slate-900 leading-normal">
                    {property.floor !== null && property.floor !== undefined
                      ? property.floor
                      : 0}
                  </strong>
                </div>

                <div>
                  <span className="block text-[10px] font-black uppercase tracking-widest text-slate-400">
                    Número de Sótanos
                  </span>
                  <strong className="mt-1 block text-sm font-semibold text-slate-900 leading-normal">
                    {property.basement !== null &&
                    property.basement !== undefined
                      ? property.basement
                      : 0}
                  </strong>
                </div>
              </div>
            </div>
          </>
        </section>
      )}
      {canViewInformation && isEditing && (
        <AdminModal
          appearance="editor"
          open
          title="Editar inmueble"
          onClose={() => {
            if (!isSaving) handleCancelEdit();
          }}
          maxWidthClassName="max-w-[620px]"
          footer={
            <EditorActions
              form="property-edit"
              busy={isSaving}
              cancel={handleCancelEdit}
            />
          }>
          <form
            id="property-edit"
            onSubmit={handleEditSubmit}
            className={style.baseForm}>
            <PropertyCover
              src={imagePreview}
              choose={chooseFile}
              disabled={isSaving}
              remove={handleRemoveImage}
            />
            <PropertyFields
              values={{
                name: editName,
                code: editCode,
                city: editCity,
                address: editAddress,
                floor: editFloor,
                basement: editBasement,
              }}
              setters={{
                name: setEditName,
                code: setEditCode,
                city: setEditCity,
                address: setEditAddress,
                floor: setEditFloor,
                basement: setEditBasement,
              }}
              disabled={isSaving}
            />

            {editError && (
              <p role="alert" className="text-sm text-red-700">
                {editError}
              </p>
            )}
          </form>
        </AdminModal>
      )}

      {canManage && isStatusModalOpen && (
        <AdminModal
          open
          appearance="editor"
          maxWidthClassName="max-w-[440px]"
          title={
            statusAction === 'deactivate'
              ? 'Dar de baja el inmueble'
              : 'Reactivar inmueble'
          }
          onClose={() => {
            if (!isSaving) setIsStatusModalOpen(false);
          }}
          footer={
            <EditorActions
              busy={isSaving}
              cancel={() => setIsStatusModalOpen(false)}
              submit={handleToggleStatus}
              danger={statusAction === 'deactivate'}
              label={
                statusAction === 'deactivate' ? 'Dar de baja' : 'Reactivar'
              }
            />
          }>
          <div className={style.statusBody}>
            <strong>{property.name}</strong>
            <p>
              {statusAction === 'deactivate'
                ? 'Dejará de aparecer en las nuevas programaciones. Se conservarán sus datos y su historial.'
                : 'Volverá a estar disponible para asignaciones y programaciones.'}
            </p>
            {statusError && <p role="alert">{statusError}</p>}
          </div>
        </AdminModal>
      )}

      {/* Hidden file inputs always mounted on the DOM */}
      <input
        type="file"
        ref={eqFileInputRef}
        onChange={handleEqFileChange}
        accept="image/*"
        className="hidden"
      />
    </main>
  );
}

function PropertyWorkspace() {
  const params = useSearchParams();
  const path = usePathname();
  const detail = !!params.get('ficha');

  function back() {
    if (window.history.state?.fromList) {
      window.history.back();
      return;
    }
    const next = new URLSearchParams(params.toString());
    for (const key of ['ficha', 'editar', 'historial']) next.delete(key);
    window.history.replaceState(null, '', path + '?' + next);
  }

  return (
    <>
      <div hidden={detail}>
        <PropertyDetailContent />
      </div>
      {detail && (
        <AssetDetail
          onReturn={back}
          onSaved={() => window.dispatchEvent(new Event('gema:asset-updated'))}
        />
      )}
    </>
  );
}

export default function AdminPropertyDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="p-4 sm:p-8">
          <LoadingPanel>Cargando inmueble…</LoadingPanel>
        </div>
      }>
      <PropertyWorkspace />
    </Suspense>
  );
}
