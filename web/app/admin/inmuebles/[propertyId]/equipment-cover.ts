import type { AdminEquipmentTypeRow } from '@/types/admin';

const productPhotos: Record<string, string> = {
  JF: 'GJX-36_Inlet.png',
  PRE: 'AX-72-300_Feet.png',
  EXM: 'QEI-27-300_Feet.png',
  INA: 'QEI-24-100_Galvanized.png',
  EXA: 'QEI-27-300_Feet.png',
  BADP: 'FI.png',
  BADC: 'FI.png',
  BBAR: 'BBAR.png',
  BDTQ: 'BDTQ.png',
  BDOP: 'BDTQ.png',
  CPTAG: 'CPTAG.png',
  LUZ: 'LUZ.png',
  PAT: 'PAT.jpg',
  SRVDC: 'SRVDC.jpg',
  TANQUELE: 'TANQUELE.jpg',
  TFILT: 'TFILT.png',
  THIDRO: 'THIDRO.jpg',
  VRPS: 'VRPS.png',
};
const legacyCameras = 'centrales_telefonicas_1782421948180.webp';
const legacyPhones = 'circuito_cerrado_de_television_1782422021916.webp';
export function cover(type: AdminEquipmentTypeRow) {
  const photo = type.image_url;
  if (!photo) return null;
  // Only the original pair was inverted. Respect subsequent uploads.
  if (type.abreviatura === 'CCTV' && photo.endsWith(legacyPhones))
    return photo.replace(legacyPhones, legacyCameras);
  if (type.abreviatura === 'CENTTEL' && photo.endsWith(legacyCameras))
    return photo.replace(legacyCameras, legacyPhones);
  return photo;
}

export function catalogPhoto(code: string | null) {
  const filename = code && productPhotos[code];
  return filename ? '/equipment-catalog/' + filename : null;
}
