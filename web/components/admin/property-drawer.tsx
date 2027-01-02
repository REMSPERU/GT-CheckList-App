import { EditorActions } from '@/components/ui/editor-actions';
import { usePropertyImage } from '@/modules/properties/hooks/use-property-image';

import {
  propertyPayload,
  propertyError,
} from '@/modules/properties/domain/form';

import { PropertyFields } from '@/components/admin/property-fields';
import { PropertyCover } from '@/components/admin/property-cover';
import { Button } from '@/components/ui/button';

import { useEffect, useRef, useState } from 'react';

import { getSupabaseClient } from '@/lib/supabase-browser';
import {
  createAdminProperty,
  updateAdminProperty,
} from '@/services/admin/properties.service';
import type { AdminPropertyRow } from '@/types/admin';
import { uploadPropertyPhoto } from '@/utils/upload-image';
import { X, AlertTriangle } from 'lucide-react';

interface PropertyDrawerProps {
  open: boolean;
  onClose: () => void;
  onSaveSuccess: (property: AdminPropertyRow, isNew: boolean) => void;
  propertyToEdit?: AdminPropertyRow | null;
}

export function PropertyDrawer({ open, ...props }: PropertyDrawerProps) {
  return open ? (
    <PropertyForm key={props.propertyToEdit?.id ?? 'new'} {...props} />
  ) : null;
}

function PropertyForm({
  onClose,
  onSaveSuccess,
  propertyToEdit = null,
}: Omit<PropertyDrawerProps, 'open'>) {
  const [name, setName] = useState(propertyToEdit?.name ?? '');
  const [code, setCode] = useState(propertyToEdit?.code ?? '');
  const [city, setCity] = useState(propertyToEdit?.city ?? '');
  const [address, setAddress] = useState(propertyToEdit?.address ?? '');
  const [floor, setFloor] = useState(String(propertyToEdit?.floor ?? ''));
  const [basement, setBasement] = useState(
    String(propertyToEdit?.basement ?? ''),
  );
  const [imageUrl, setImageUrl] = useState(propertyToEdit?.image_url ?? '');
  const [isActive, setIsActive] = useState(propertyToEdit?.is_active !== false);

  const { selectedFile, imagePreview, chooseFile, resetImage } =
    usePropertyImage(propertyToEdit?.image_url || null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const drawerRef = useRef<HTMLElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = () => {
      if (!isSubmitting) onClose();
    };
  }, [onClose, isSubmitting]);

  // Focus trap & keyboard listener
  useEffect(() => {
    previousFocusRef.current = document.activeElement as HTMLElement;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();

      if (e.key === 'Tab' && drawerRef.current) {
        const focusable = drawerRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        } else if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    const firstInput = drawerRef.current?.querySelector<HTMLElement>(
      'input:not([type="hidden"]), button, select, textarea',
    );
    firstInput?.focus();

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, []);

  const handleRemoveImage = () => {
    resetImage(null);
    setImageUrl('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    try {
      setIsSubmitting(true);
      setErrorMessage(null);
      const supabase = getSupabaseClient();
      let finalImageUrl = imageUrl;

      // Upload file to Supabase if a new file is chosen
      if (selectedFile) {
        try {
          finalImageUrl = await uploadPropertyPhoto(
            supabase,
            selectedFile,
            name.trim(),
          );
        } catch (uploadError) {
          throw new Error(
            uploadError instanceof Error
              ? `Error al subir imagen: ${uploadError.message}`
              : 'Error al subir la imagen',
          );
        }
      }

      const propertyData = propertyPayload({
        name,
        code,
        city,
        address,
        floor,
        basement,
        imageUrl: finalImageUrl,
      });

      let result: AdminPropertyRow;
      if (propertyToEdit) {
        result = await updateAdminProperty(
          supabase,
          propertyToEdit.id,
          propertyData,
        );
      } else {
        result = await createAdminProperty(supabase, {
          ...propertyData,
          is_active: isActive,
        });
      }

      onSaveSuccess(result, !propertyToEdit);
      onClose();
    } catch (error) {
      setErrorMessage(propertyError(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-[#061711]/65 backdrop-blur-[4px] animate-backdrop-in"
        onClick={() => onCloseRef.current()}
      />

      {/* Drawer Body */}
      <section
        ref={drawerRef}
        className="relative z-10 flex h-full w-full max-w-[500px] flex-col border-l border-slate-200 bg-white shadow-2xl animate-drawer-in"
        role="dialog"
        aria-modal="true"
        aria-labelledby="property-drawer-title">
        <header className="flex shrink-0 items-center justify-between border-b border-[#dbe6ea] px-5 py-3 text-[#172d42]">
          <h2
            id="property-drawer-title"
            className="text-lg font-bold tracking-tight">
            {propertyToEdit ? 'Editar inmueble' : 'Nuevo inmueble'}
          </h2>
          <Button
            variant="ghost"
            className="!px-2"
            disabled={isSubmitting}
            onClick={() => onCloseRef.current()}
            aria-label="Cerrar panel de inmueble">
            <X size={17} />
          </Button>
        </header>
        {/* Form Content */}
        <form
          aria-busy={isSubmitting}
          onSubmit={handleSubmit}
          className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div
            inert={isSubmitting}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6">
            <div className="grid gap-5">
              <PropertyCover
                src={imagePreview}
                choose={chooseFile}
                disabled={isSubmitting}
                remove={handleRemoveImage}
              />
              <PropertyFields
                values={{ name, code, city, address, floor, basement }}
                setters={{
                  name: setName,
                  code: setCode,
                  city: setCity,
                  address: setAddress,
                  floor: setFloor,
                  basement: setBasement,
                }}
                disabled={isSubmitting}
              />

              {!propertyToEdit && (
                <div className="flex items-center justify-between border-t border-slate-200 pt-4 text-sm font-semibold text-slate-700">
                  Inmueble activo
                  <button
                    type="button"
                    onClick={() => setIsActive(!isActive)}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
                      isActive ? 'bg-emerald-600' : 'bg-slate-300'
                    }`}
                    role="switch"
                    aria-label="Inmueble activo"
                    aria-checked={isActive}>
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                        isActive ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              )}
            </div>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="mx-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-semibold text-red-700">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="flex shrink-0 justify-end gap-2 border-t border-[#dbe6ea] bg-[#f6f9f9] px-5 py-3">
            <EditorActions
              busy={isSubmitting}
              cancel={() => onCloseRef.current()}
              label={propertyToEdit ? 'Guardar cambios' : 'Crear inmueble'}
            />
          </div>
        </form>
      </section>
    </div>
  );
}
