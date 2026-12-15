export type GemaRole =
  | 'SUPERVISOR'
  | 'TECNICO'
  | 'AUDITOR'
  | 'SUPERADMIN'
  | 'PROVEEDOR'
  | 'GUEST';

export const PROVIDER_ROLE_AVAILABLE_FOR_ASSIGNMENT = false;

/** Accept the legacy value while saved sessions and assignments are migrated. */
export function normalizeGemaRole(value: unknown): GemaRole | null {
  switch (value) {
    case 'TECNICO_REMS':
      return 'TECNICO';
    case 'SUPERVISOR':
    case 'TECNICO':
    case 'AUDITOR':
    case 'SUPERADMIN':
    case 'PROVEEDOR':
    case 'GUEST':
      return value;
    default:
      return null;
  }
}

export function getGemaPermissions(role: GemaRole | null) {
  const isAdmin = role === 'SUPERADMIN';
  const isSupervisor = role === 'SUPERVISOR' || isAdmin;
  const isAuditor = role === 'AUDITOR';
  const isTechnician = role === 'TECNICO';
  const isProvider = role === 'PROVEEDOR';
  const canSubmitChecklists = isTechnician || isAdmin;

  return {
    canSubmitChecklists,
    canUseChecklists: canSubmitChecklists || isAuditor,
    canScheduleChecklists: isAdmin,
    canViewInventory: isAuditor || isSupervisor,
    canEditAssets: isAuditor || isSupervisor,
    canManageAssets: isSupervisor,
    canCreateMobileAssets: isAdmin,
    canScheduleMaintenance: isSupervisor || isProvider,
    canExecuteMaintenance: isSupervisor || isProvider,
    canGenerateMaintenanceReports: isSupervisor || isProvider,
    canScanEquipment: canSubmitChecklists || isAuditor || isSupervisor,
    hasAssignedPropertyScope: isTechnician || isAuditor || isProvider,
  };
}
