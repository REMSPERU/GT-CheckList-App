export function inventoryAccess(role?: string | null) {
  const admin = role === 'SUPERADMIN';
  const assigned = role === 'AUDITOR';
  const limited = assigned || role === 'SUPERVISOR';
  return {
    allowed: admin || limited,
    limited,
    canRetire: admin || assigned,
  };
}
