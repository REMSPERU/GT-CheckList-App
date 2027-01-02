import { useCallback, useEffect, useState } from 'react';

/** La URL temporal pertenece al formulario, nunca se persiste en la ficha. */
export function usePropertyImage(initial: string | null = null) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState(initial);

  useEffect(() => {
    if (!imagePreview?.startsWith('blob:')) return;
    return () => URL.revokeObjectURL(imagePreview);
  }, [imagePreview]);

  function chooseFile(file: File) {
    setSelectedFile(file);
    setImagePreview(URL.createObjectURL(file));
  }
  const resetImage = useCallback((url: string | null) => {
    setSelectedFile(null);
    setImagePreview(url);
  }, []);
  return { imagePreview, selectedFile, chooseFile, resetImage };
}
