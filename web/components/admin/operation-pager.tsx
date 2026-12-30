import { ChevronLeft, ChevronRight } from 'lucide-react';
import styles from './operation-views.module.css';
export function Pager({
  page,
  total,
  size,
  label,
  onChange,
}: {
  page: number;
  total: number;
  size: number;
  label: string;
  onChange: (page: number) => void;
}) {
  if (total <= size) return null;
  return (
    <div className={styles.pager}>
      <span aria-live="polite">
        {page * size + 1}–{Math.min((page + 1) * size, total)} de {total}{' '}
        {label}
      </span>
      <button
        type="button"
        aria-label={'Página anterior de ' + label}
        disabled={page === 0}
        onClick={() => onChange(page - 1)}>
        <ChevronLeft size={17} />
      </button>
      <button
        type="button"
        aria-label={'Página siguiente de ' + label}
        disabled={(page + 1) * size >= total}
        onClick={() => onChange(page + 1)}>
        <ChevronRight size={17} />
      </button>
    </div>
  );
}
