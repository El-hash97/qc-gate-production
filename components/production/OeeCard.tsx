import type { OeeBreakdown } from '@/utils/oee';
import { toPercent } from '@/utils/oee';
import styles from './OeeCard.module.css';

// The plant's OEE target: below it the card and the charts flag the value.
export const OEE_LIMIT = 85;

interface OeeCardProps {
  // null = nothing to measure yet (or the source can't be read): dashes, not 0%.
  oee: OeeBreakdown | null;
  // The basis of AV ("CT 50 dtk · 72 pcs/jam"); '' on the combined view.
  caption?: string;
}

export function OeeCard({ oee, caption }: OeeCardProps) {
  const percent = oee && toPercent(oee.oee);
  const factors = (['av', 'pe', 'rq'] as const).map((key) => ({ label: key.toUpperCase(), value: oee && toPercent(oee[key]) }));

  return (
    <div className={styles.card} role="group" aria-label="Ringkasan OEE">
      <div className={styles.main}>
        <div className={styles.label}>
          OEE
          {percent !== null && percent < OEE_LIMIT && (
            <span className={percent < 60 ? styles.chipBad : styles.chipWarn}>di bawah {OEE_LIMIT}%</span>
          )}
        </div>
        <div className={styles.value}>{percent === null ? '—' : `${percent}%`}</div>
        {caption && <div className={styles.caption}>{caption}</div>}
      </div>
      <div className={styles.factors}>
        {factors.map(({ label, value }) => (
          <div className={styles.factor} key={label}>
            <span>{label}</span>
            <span className={styles.track}>
              {value !== null && <span className={value < OEE_LIMIT ? styles.fillWarn : styles.fill} style={{ width: `${value}%` }} />}
            </span>
            <b>{value === null ? '—' : `${value}%`}</b>
          </div>
        ))}
      </div>
    </div>
  );
}
