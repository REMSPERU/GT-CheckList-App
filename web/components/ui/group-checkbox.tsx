'use client';

import styles from './group-checkbox.module.css';
interface SelectionProps {
  name: string;
  total: number;
  count: number;
  pick: (add: boolean) => void;
}
export function GroupCheckbox(props: SelectionProps) {
  return <SelectionCheckbox {...props} className={styles.box} />;
}

export function SelectionCheckbox({
  name,
  total,
  count,
  pick,
  className,
}: SelectionProps & { className?: string }) {
  return (
    <input
      type="checkbox"
      className={className}
      aria-label={name}
      ref={el => {
        if (el) el.indeterminate = count > 0 && count < total;
      }}
      disabled={!total}
      checked={!!total && count === total}
      onChange={() => pick(count === 0)}
    />
  );
}
