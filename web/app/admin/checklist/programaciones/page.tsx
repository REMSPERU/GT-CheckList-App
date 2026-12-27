'use client';

import { Suspense } from 'react';
import { redirect, useSearchParams } from 'next/navigation';

function LegacySchedules() {
  const query = new URLSearchParams(useSearchParams().toString());
  query.delete('diseno');
  return redirect(
    '/admin/checklist/configuracion' +
      (query.size ? '?' + query.toString() : ''),
  );
}

export default function LegacySchedulesPage() {
  return (
    <Suspense fallback={null}>
      <LegacySchedules />
    </Suspense>
  );
}
