'use client';

import { usePropertyDetail } from './use-property-detail';

import { PropertyFields } from '@/components/admin/property-fields';
import { LoadingPanel, LoadingSpinner } from '@/components/ui/request-status';
import Image from 'next/image';
import { Suspense } from 'react';
import Link from 'next/link';
import { PropertyHeader } from '@/components/admin/property-header';
import { EquipmentDetailLoading } from '@/components/admin/equipment-detail/loading';
import { usePathname, useSearchParams } from 'next/navigation';
import dynamic from 'next/dynamic';
import {
  ArrowLeft,
  Camera,
  AlertTriangle,
  CheckCircle2,
  Edit2,
  X,
  AlertCircle,
} from 'lucide-react';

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

function PropertyDetailContent() {
  const {
    navigation: {
      searchParams,
      metricHost,
      setMetricHost,
      inventoryGroup,
      canManage,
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
      fileInputRef,
      bannerFileInputRef,
      setSelectedEqType,
      uploadingTypeId,
      eqFileInputRef,
      handleFileChange,
      handleRemoveImage,
      handleBannerFileChange,
    },
    activation: {
      isStatusModalOpen,
      setIsStatusModalOpen,
      statusAction,
      setStatusAction,
    },
    form: {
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
      editIsActive,
      setEditIsActive,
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
          <Link
            href="/admin/inmuebles"
            className="inline-flex items-center gap-2 text-sm font-bold text-emerald-800 hover:underline">
            <ArrowLeft className="h-4 w-4" />
            <span>Volver a Inmuebles</span>
          </Link>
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
        saving={isSaving}
        onPhoto={() => bannerFileInputRef.current?.click()}
        changeTab={tab => {
          setQueryParams({ tab });
          setIsEditing(false);
        }}
      />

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
      ) : (
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {!isEditing ? (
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
                  <button
                    type="button"
                    onClick={() => {
                      setEditIsActive(property.is_active !== false);
                      setEditError('');
                      setIsEditing(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-800 border border-emerald-200 transition hover:bg-emerald-100 shadow-sm cursor-pointer">
                    <Edit2 className="h-3.5 w-3.5" />
                    <span>Editar Datos</span>
                  </button>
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

              {/* Status control administration card */}
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <h3 className="m-0 text-base font-black text-slate-950 border-b border-slate-100 pb-4 mb-4">
                  Operación y Estado
                </h3>

                <div className="grid gap-5">
                  <div className="flex items-center gap-3">
                    {property.is_active !== false ? (
                      <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200/50 px-3 py-2.5 text-emerald-900 font-bold text-xs w-full shadow-sm">
                        <span className="relative flex h-2 w-2">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                        </span>
                        <span>Inmueble Operativo (Activo)</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 rounded-xl bg-slate-100 border border-slate-200 px-3 py-2.5 text-slate-600 font-bold text-xs w-full shadow-sm">
                        <span className="relative flex h-2 w-2">
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-slate-400"></span>
                        </span>
                        <span>Dado de Baja (Inactivo)</span>
                      </div>
                    )}
                  </div>

                  <p className="m-0 text-[11px] text-slate-500 leading-relaxed font-semibold">
                    {property.is_active !== false
                      ? 'Desactivar un inmueble impedirá que se creen nuevos checklists de inspección asociados a él. También lo ocultará de los formularios en la app móvil.'
                      : 'Activar el inmueble lo habilitará nuevamente para la asignación de mantenimientos y checklists, volviendo a aparecer para los auditores.'}
                  </p>

                  {property.is_active !== false ? (
                    <button
                      type="button"
                      onClick={() => {
                        setStatusAction('deactivate');
                        setIsStatusModalOpen(true);
                      }}
                      className="w-full inline-flex justify-center items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-bold text-red-700 transition hover:bg-red-100 cursor-pointer shadow-sm">
                      <AlertTriangle className="h-4 w-4" />
                      <span>Dar de Baja Inmueble</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setStatusAction('activate');
                        setIsStatusModalOpen(true);
                      }}
                      className="w-full inline-flex justify-center items-center gap-2 rounded-xl bg-emerald-800 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-950 cursor-pointer shadow-sm">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Reactivar Inmueble</span>
                    </button>
                  )}
                </div>
              </div>
            </>
          ) : (
            /* Editing form wrapper layout (takes full 3 columns) */
            <form
              onSubmit={handleEditSubmit}
              className="lg:col-span-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm max-w-3xl">
              <div className="border-b border-slate-100 pb-4 mb-5">
                <h2 className="m-0 text-base font-black text-slate-950">
                  Editar Datos del Inmueble
                </h2>
                <p className="m-0 mt-0.5 text-xs text-slate-500 font-semibold">
                  Modifica los parámetros físicos y de estado del inmueble.
                </p>
              </div>

              <div className="grid gap-5">
                {/* Banner/Cover Image Area in Form */}
                <div>
                  <label className="mb-2 block text-xs font-black uppercase tracking-wider text-slate-500">
                    Foto de Portada
                  </label>
                  {imagePreview ? (
                    <div
                      onClick={() => fileInputRef.current?.click()}
                      className="group relative aspect-[16/6] w-full cursor-pointer overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-inner">
                      <Image
                        fill
                        unoptimized
                        src={imagePreview}
                        alt="Portada"
                        className="h-full w-full object-cover"
                      />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100 transition-all duration-200">
                        <span className="text-white font-bold text-xs bg-slate-900/70 border border-white/20 px-4 py-2 rounded-full backdrop-blur-sm">
                          📷 Seleccionar otra imagen
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          handleRemoveImage();
                        }}
                        className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-red-600 font-bold text-white shadow-md hover:bg-red-700 transition"
                        title="Eliminar portada">
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <div
                      onClick={() => fileInputRef.current?.click()}
                      className="flex aspect-[16/6] w-full cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 text-center transition hover:border-emerald-600 hover:bg-white">
                      <Camera className="h-8 w-8 text-slate-400 mb-1" />
                      <strong className="text-xs text-slate-700">
                        Subir una nueva imagen
                      </strong>
                      <span className="text-[10px] text-slate-400 mt-0.5">
                        Formato WebP o JPG recomendado
                      </span>
                    </div>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    ref={fileInputRef}
                    className="hidden"
                    onChange={handleFileChange}
                  />
                </div>

                {/* Form fields */}
                <div className="grid gap-4">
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

                  {/* Form active/inactive switch */}
                  <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm mt-2">
                    <div>
                      <label className="block text-xs font-black uppercase tracking-wider text-slate-700">
                        Estado del Inmueble
                      </label>
                      <p className="m-0 mt-0.5 text-[11px] text-slate-500 font-semibold">
                        {editIsActive
                          ? 'El inmueble se guardará como activo y visible en la app.'
                          : 'El inmueble se guardará como inactivo (de baja).'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditIsActive(!editIsActive)}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                        editIsActive ? 'bg-emerald-600' : 'bg-slate-300'
                      }`}
                      role="switch"
                      aria-checked={editIsActive}>
                      <span
                        aria-hidden="true"
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                          editIsActive ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>

              {editError && (
                <p role="alert" className="text-sm text-red-700">
                  {editError}
                </p>
              )}
              {/* Form Action Controls */}
              <div className="flex justify-end gap-3 border-t border-slate-100 pt-5 mt-5">
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  disabled={isSaving}
                  className="rounded-full bg-slate-100 px-6 py-2.5 text-xs font-bold text-slate-800 hover:bg-slate-200 transition cursor-pointer">
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="rounded-full bg-emerald-800 px-6 py-2.5 text-xs font-bold text-white hover:bg-emerald-950 transition flex items-center justify-center gap-2 shadow-sm cursor-pointer">
                  {isSaving ? (
                    <>
                      <LoadingSpinner />
                      <span>Guardando...</span>
                    </>
                  ) : (
                    <span>Guardar Cambios</span>
                  )}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {/* Confirmation Status Modal overlay */}
      {isStatusModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm"
            onClick={() => setIsStatusModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl animate-in fade-in zoom-in-95 duration-250">
            <div
              className={`flex h-11 w-11 items-center justify-center rounded-xl mb-4 ${
                statusAction === 'deactivate'
                  ? 'bg-red-50 text-red-600'
                  : 'bg-emerald-50 text-emerald-800'
              }`}>
              <AlertTriangle className="h-5.5 w-5.5" />
            </div>

            <h4 className="m-0 text-base font-black text-slate-950 leading-tight">
              {statusAction === 'deactivate'
                ? '¿Confirmar dar de baja?'
                : '¿Confirmar reactivación?'}
            </h4>

            <p className="mt-2 text-xs text-slate-500 leading-relaxed font-semibold">
              {statusAction === 'deactivate'
                ? 'Esta acción marcará el inmueble como inactivo. Se desactivará en las listas del auditor y nuevas planificaciones.'
                : 'Esta acción volverá a activar el inmueble para su uso y asignaciones en el panel y app móvil.'}
            </p>

            <div className="mt-5 flex gap-3">
              <button
                type="button"
                onClick={() => setIsStatusModalOpen(false)}
                className="flex-1 rounded-xl border border-slate-200 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50 transition cursor-pointer">
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleToggleStatus}
                disabled={isSaving}
                className={`flex-1 rounded-xl py-2.5 text-xs font-bold text-white transition flex justify-center items-center gap-1.5 shadow-sm cursor-pointer ${
                  statusAction === 'deactivate'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-emerald-800 hover:bg-emerald-950'
                }`}>
                {isSaving && <LoadingSpinner />}
                <span>
                  {statusAction === 'deactivate' ? 'Dar de Baja' : 'Reactivar'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hidden file inputs always mounted on the DOM */}
      <input
        type="file"
        ref={eqFileInputRef}
        onChange={handleEqFileChange}
        accept="image/*"
        className="hidden"
      />
      <input
        type="file"
        ref={bannerFileInputRef}
        onChange={handleBannerFileChange}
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
