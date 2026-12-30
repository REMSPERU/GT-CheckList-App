'use client';

import styles from './group-checkbox.module.css';
export function GroupCheckbox({
  name,
  total,
  count,
  pick,
}: {
  name: string;
  total: number;
  count: number;
  pick: (add: boolean) => void;
}) {
  return (
    <input
      type="checkbox"
      className={styles.box}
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
