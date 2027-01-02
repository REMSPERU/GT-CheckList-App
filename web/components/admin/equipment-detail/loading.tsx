import { RequestStatus } from '@/components/ui/request-status';
import s from './styles.module.css';

export function EquipmentDetailLoading() {
  return (
    <div className={s.root}>
      <div className={s.loading}>
        <RequestStatus>Cargando ficha…</RequestStatus>
        <div aria-hidden="true" />
        <div aria-hidden="true" />
        <div aria-hidden="true" />
      </div>
    </div>
  );
}
