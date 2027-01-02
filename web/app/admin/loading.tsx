import { LoadingPanel } from '@/components/ui/request-status';

export default function AdminLoading() {
  return (
    <div className="p-4 sm:p-8">
      <LoadingPanel>Cargando sección…</LoadingPanel>
    </div>
  );
}
