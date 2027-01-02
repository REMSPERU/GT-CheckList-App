'use client';

import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { inventoryAccess } from '@/modules/inventory/domain/access';
import Inventory from './_inventory/inventory';

export default function AdminEquipmentsPage() {
  const { user } = useAdminSession();
  if (!user?.is_active || !inventoryAccess(user.role).allowed) return null;
  return <Inventory key={user.id + user.role} />;
}
