'use client';

import styles from './CounterCard.module.css';

interface CounterCardProps {
  label: string;
  variant: 'ok' | 'repair' | 'ng';
  value: number;
  onIncrement: () => void;
  onDecrement: () => void;
  readOnly?: boolean; // angka dari CASPER: tampil tanpa tombol +/−
}

export function CounterCard({ label, variant, value, onIncrement, onDecrement, readOnly }: CounterCardProps) {
  return (
    <div className={`${styles.card} ${styles[variant]}`}>
      <div className={styles.label}>{label}</div>
      <div className={styles.value}>{value}</div>
      {!readOnly && <div className={styles.actions}>
        <button type="button" className={styles.button} onClick={onIncrement} aria-label={`Tambah ${label}`}>+</button>
        <button type="button" className={styles.button} onClick={onDecrement} aria-label={`Kurang ${label}`}>−</button>
      </div>}
    </div>
  );
}
