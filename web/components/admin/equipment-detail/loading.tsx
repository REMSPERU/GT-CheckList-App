import { LoadingPanel } from '@/components/ui/request-status';
import s from './styles.module.css';

export function EquipmentDetailLoading() {
  return (
    <div className={s.root}>
      <LoadingPanel variant="cards">Cargando ficha…</LoadingPanel>
    </div>
  );
}
