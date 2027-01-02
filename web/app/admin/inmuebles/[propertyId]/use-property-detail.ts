'use client';

import { usePropertyImage } from '@/modules/properties/hooks/use-property-image';

import {
  propertyPayload,
  propertyError,
} from '@/modules/properties/domain/form';

import { useEffect, useMemo, useRef, useState } from 'react';
import { inventoryGroups } from './inventory-groups';
import {
  useParams,
  useRouter,
  usePathname,
  useSearchParams,
} from 'next/navigation';
import { useAdminSession } from '@/hooks/auth/use-admin-session';

import { usePropertyAssets } from '@/hooks/admin/use-property-assets';
import { getSupabaseClient } from '@/lib/supabase-browser';
import {
  listAdminEquipmentTypes,
  updateAdminEquipmentTypeImage,
} from '@/services/admin/equipment-types.service';
import {
  getAdminProperty,
  updateAdminProperty,
  updateAdminPropertyImage,
} from '@/services/admin/properties.service';
import type { AdminEquipmentTypeRow, AdminPropertyRow } from '@/types/admin';
import {
  uploadPropertyPhoto,
  uploadEquipmentTypePhoto,
} from '@/utils/upload-image';

export function usePropertyDetail() {
  const params = useParams<{ propertyId: string }>();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [metricHost, setMetricHost] = useState<HTMLDivElement | null>(null);
  const inventoryGroup = searchParams.get('tipo');
  const requestedTab = searchParams.get('tab');
  const { user } = useAdminSession();
  const canManage = !!user?.is_active && user.role === 'SUPERADMIN';
  const legacyWeights =
    requestedTab === 'checklists' &&
    searchParams.get('checklistSection') === 'ponderaciones';
  const activeTab =
    requestedTab === 'operatividad' || (canManage && legacyWeights)
      ? 'operatividad'
      : requestedTab === 'checklists' || requestedTab === 'info'
        ? requestedTab
        : 'systems';
  const requestedPage = Number(searchParams.get('checklistPage'));
  const checklistPage =
    Number.isSafeInteger(requestedPage) && requestedPage > 0
      ? requestedPage
      : 1;

  // Helper to update search params
  const setQueryParams = (newParams: Record<string, string | null>) => {
    const nextParams = new URLSearchParams(
      newParams.tab ? undefined : searchParams.toString(),
    );
    Object.entries(newParams).forEach(([key, value]) => {
      if (value === null) {
        nextParams.delete(key);
      } else {
        nextParams.set(key, value);
      }
    });
    router.push(`${pathname}?${nextParams.toString()}`, { scroll: false });
  };

  const [property, setProperty] = useState<AdminPropertyRow | null>(null);
  const [equipmentTypes, setEquipmentTypes] = useState<AdminEquipmentTypeRow[]>(
    [],
  );
  const { equipos, loadingAssets, assetError } = usePropertyAssets(
    params.propertyId,
  );

  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [editError, setEditError] = useState('');
  const [isEditing, setIsEditing] = useState(false);

  // Form states
  const [editName, setEditName] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editFloor, setEditFloor] = useState('');
  const [editBasement, setEditBasement] = useState('');
  const [editImageUrl, setEditImageUrl] = useState('');
  const [editIsActive, setEditIsActive] = useState(true);

  // Status operation modal states
  const [isStatusModalOpen, setIsStatusModalOpen] = useState(false);
  const [statusAction, setStatusAction] = useState<'activate' | 'deactivate'>(
    'deactivate',
  );

  const { selectedFile, imagePreview, chooseFile, resetImage } =
    usePropertyImage();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bannerFileInputRef = useRef<HTMLInputElement>(null);

  const [selectedEqType, setSelectedEqType] =
    useState<AdminEquipmentTypeRow | null>(null);
  const [uploadingTypeId, setUploadingTypeId] = useState<string | null>(null);
  const eqFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let isMounted = true;

    async function loadData() {
      if (!params.propertyId) return;
      try {
        setIsLoading(true);
        setErrorMessage(null);
        const supabase = getSupabaseClient();

        const [propRes, typesRes] = await Promise.all([
          getAdminProperty(supabase, params.propertyId),
          listAdminEquipmentTypes(supabase),
        ]);

        if (!isMounted) return;

        if (!propRes) {
          throw new Error('No se encontró el inmueble solicitado');
        }

        setProperty(propRes);
        setEquipmentTypes(typesRes);

        // Populate edit form
        setEditName(propRes.name || '');
        setEditCode(propRes.code || '');
        setEditCity(propRes.city || '');
        setEditAddress(propRes.address || '');
        setEditFloor(
          propRes.floor !== null && propRes.floor !== undefined
            ? String(propRes.floor)
            : '',
        );
        setEditBasement(
          propRes.basement !== null && propRes.basement !== undefined
            ? String(propRes.basement)
            : '',
        );
        setEditImageUrl(propRes.image_url || '');
        resetImage(propRes.image_url || null);
        setEditIsActive(propRes.is_active !== false);
      } catch (error) {
        if (isMounted) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : 'Error al cargar los datos',
          );
        }
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    void loadData();

    return () => {
      isMounted = false;
    };
  }, [params.propertyId, resetImage]);

  // Reset scroll to top immediately when component mounts to prevent scroll jump flash
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, []);

  const roots = useMemo(
    () => equipos.filter(item => !item.checklist_parent_id),
    [equipos],
  );

  const systemsWithCounts = useMemo(
    () => inventoryGroups(equipmentTypes, roots),
    [equipmentTypes, roots],
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      chooseFile(file);
    }
  };

  const handleRemoveImage = () => {
    resetImage(null);
    setEditImageUrl('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleBannerFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (file && property) {
      try {
        setIsSaving(true);
        const supabase = getSupabaseClient();

        // 1. Upload to Supabase Storage
        const finalImageUrl = await uploadPropertyPhoto(
          supabase,
          file,
          property.name,
        );

        // 2. Update column in database
        await updateAdminPropertyImage(
          supabase,
          params.propertyId,
          finalImageUrl,
        );

        // 3. Update local state
        setProperty(prev =>
          prev ? { ...prev, image_url: finalImageUrl } : null,
        );
        setEditImageUrl(finalImageUrl);
        resetImage(finalImageUrl);
        alert('Foto de portada actualizada con éxito');
      } catch (error) {
        console.error('Error updating property image:', error);
        alert(
          error instanceof Error
            ? error.message
            : 'Error al actualizar la foto de portada',
        );
      } finally {
        setIsSaving(false);
        if (bannerFileInputRef.current) {
          bannerFileInputRef.current.value = '';
        }
      }
    }
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
    if (property) {
      setEditName(property.name || '');
      setEditCode(property.code || '');
      setEditCity(property.city || '');
      setEditAddress(property.address || '');
      setEditFloor(
        property.floor !== null && property.floor !== undefined
          ? String(property.floor)
          : '',
      );
      setEditBasement(
        property.basement !== null && property.basement !== undefined
          ? String(property.basement)
          : '',
      );
      setEditImageUrl(property.image_url || '');
      resetImage(property.image_url || null);
      setEditIsActive(property.is_active !== false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setEditError('');
    try {
      setIsSaving(true);
      const supabase = getSupabaseClient();
      let finalImageUrl = editImageUrl;

      if (selectedFile) {
        finalImageUrl = await uploadPropertyPhoto(
          supabase,
          selectedFile,
          editName.trim(),
        );
      }

      const updated = await updateAdminProperty(
        supabase,
        params.propertyId,
        propertyPayload({
          name: editName,
          code: editCode,
          city: editCity,
          address: editAddress,
          floor: editFloor,
          basement: editBasement,
          imageUrl: finalImageUrl,
          isActive: editIsActive,
        }),
      );

      setProperty(updated);
      setEditImageUrl(updated.image_url || '');
      resetImage(updated.image_url || null);
      setIsEditing(false);
      alert('Cambios guardados con éxito');
    } catch (error) {
      setEditError(propertyError(error));
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!property) return;
    try {
      setIsSaving(true);
      const supabase = getSupabaseClient();
      const nextActive = statusAction === 'activate';

      const updated = await updateAdminProperty(supabase, property.id, {
        is_active: nextActive,
      });

      setProperty(updated);
      setIsStatusModalOpen(false);
      alert(
        nextActive
          ? 'Inmueble reactivado con éxito'
          : 'Inmueble dado de baja con éxito',
      );
    } catch (error) {
      console.error('Error changing property status:', error);
      alert(
        error instanceof Error
          ? error.message
          : 'Error al cambiar el estado del inmueble',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleEqFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && selectedEqType) {
      try {
        setUploadingTypeId(selectedEqType.id);
        const supabase = getSupabaseClient();

        // 1. Upload to Supabase Storage
        const publicUrl = await uploadEquipmentTypePhoto(
          supabase,
          file,
          selectedEqType.nombre,
        );

        // 2. Update column in database
        await updateAdminEquipmentTypeImage(
          supabase,
          selectedEqType.id,
          publicUrl,
        );

        // 3. Update local state
        setEquipmentTypes(prev =>
          prev.map(t =>
            t.id === selectedEqType.id ? { ...t, image_url: publicUrl } : t,
          ),
        );

        alert(`Imagen de ${selectedEqType.nombre} actualizada con éxito`);
      } catch (error) {
        console.error('Error updating equipment type image:', error);
        alert(
          error instanceof Error
            ? error.message
            : 'Error al actualizar la imagen',
        );
      } finally {
        setUploadingTypeId(null);
        setSelectedEqType(null);
        if (eqFileInputRef.current) {
          eqFileInputRef.current.value = '';
        }
      }
    }
  };

  return {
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
  };
}
