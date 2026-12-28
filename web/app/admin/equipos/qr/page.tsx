import { Suspense } from 'react';
import { PrintWorkspace } from './print-workspace';

export default function AdminEquipmentQrPage() {
  return (
    <Suspense>
      <PrintWorkspace />
    </Suspense>
  );
}
