export type AdminRole =
  | 'SUPERVISOR'
  | 'TECNICO'
  | 'AUDITOR'
  | 'SUPERADMIN'
  | 'PROVEEDOR';

export interface AdminUser {
  id: string;
  email: string;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  role: AdminRole;
  primaryRole?: AdminRole;
  canAudit?: boolean;
  is_active: boolean;
}

export interface AuthResult {
  errorMessage: string | null;
}
