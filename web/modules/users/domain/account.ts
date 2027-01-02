import type { AdminUserRow } from '@/types/admin';
export const ACCOUNT_HISTORY_LABELS: Record<string, string> = {
  create: 'Cuenta creada',
  profile: 'Datos editados',
  email: 'Correo cambiado',
  role: 'Rol o empresa cambiados',
  activate: 'Cuenta reactivada',
  deactivate: 'Cuenta desactivada',
  archive: 'Cuenta archivada',
  restore: 'Cuenta restaurada como inactiva',
  revoke: 'Sesiones cerradas',
  delete: 'Cuenta eliminada',
  password: 'Contraseña cambiada',
  assign_property: 'Inmueble asignado',
  remove_property: 'Acceso a inmueble retirado',
};
export function getUserName(user: AdminUserRow) {
  const fullName = `${user.first_name ?? ''} ${user.last_name ?? ''}`.trim();
  return fullName || user.username || user.email;
}
