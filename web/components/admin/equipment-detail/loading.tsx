import s from './styles.module.css';

export function EquipmentDetailLoading() {
  return (
    <div className={s.root}>
      <div role="status" className={s.loading}>
        <span className="sr-only">Cargando ficha…</span>
        <div aria-hidden="true" />
        <div aria-hidden="true" />
        <div aria-hidden="true" />
      </div>
    </div>
  );
}
