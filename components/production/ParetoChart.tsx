import type { ReactNode } from 'react';
import type { DefectLineMapping, DefectProduct } from '@/lib/types';
import { pareto } from '@/utils/charts';
import { suspectLinesFor } from '@/utils/defectLines';
import styles from './ParetoChart.module.css';

export type ParetoTone = 'ng' | 'repair';

export interface ParetoRow {
  label: string;
  count: number;
  percent: number;
  // Suspect line(s), quiet text beside the count.
  hint?: string;
  // Breakdown lines, opened by clicking the row.
  detail?: string[];
  onClick?: () => void;
  hasPhoto?: boolean;
}

function PhotoIcon({ has }: { has: boolean }) {
  return (
    <svg className={has ? styles.photo : undefined} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {has
        ? <><path d="M3 8h4l2-3h6l2 3h4v11H3z" /><circle cx="12" cy="13" r="3.5" /></>
        : <path d="M12 5v14M5 12h14" />}
    </svg>
  );
}

// Ranked horizontal bars: names stay readable however many types there are, and
// one type draws one row instead of one giant bar. Bar length = share of the
// biggest row; only that one is in the full colour.
export function ParetoRows({ rows, tone = 'ng' }: { rows: ParetoRow[]; tone?: ParetoTone }) {
  const max = Math.max(0, ...rows.map((r) => r.count));
  return (
    <ul className={styles.list} data-tone={tone}>
      {rows.map((r) => {
        const body = (
          <>
            <span className={styles.head}>
              <span className={styles.name}>{r.label}</span>
              {r.hint && <span className={styles.hint} title={r.hint}>{r.hint}</span>}
              <span className={styles.count}>{r.count}</span>
              <span className={styles.pct}>{r.percent}%</span>
              {r.onClick && <PhotoIcon has={!!r.hasPhoto} />}
            </span>
            <span className={styles.track}>
              <span className={r.count === max ? styles.top : styles.bar} style={{ width: `${max ? (r.count / max) * 100 : 0}%` }} />
            </span>
          </>
        );
        return (
          <li key={r.label} className={r.count === 0 ? styles.zero : undefined}>
            {r.onClick ? (
              <button type="button" className={styles.row} onClick={r.onClick} aria-label={`${r.label}, ${r.count} pcs, ${r.hasPhoto ? 'lihat' : 'tambah'} foto`}>{body}</button>
            ) : r.detail?.length ? (
              <details>
                <summary className={styles.row}>{body}</summary>
                <ul className={styles.detail}>{r.detail.map((line) => <li key={line}>{line}</li>)}</ul>
              </details>
            ) : (
              <div className={styles.row}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

interface ParetoChartProps {
  data: Record<string, number>;
  tone?: ParetoTone;
  // Suspect Defect Line master data: each row also names the line(s) likely to
  // be the source. `product` scopes it to one product ("Semua" omits it).
  mappings?: DefectLineMapping[];
  product?: DefectProduct;
  // Every row doubles as an upload/view button for a per-defect photo.
  hasPhoto?: (defectType: string) => boolean;
  onBarClick?: (defectType: string) => void;
  // Breakdown under a row (e.g. Over Dimensi combinations per die).
  detail?: (label: string) => string[];
  // Shown instead of the rows when there is nothing to rank.
  empty?: ReactNode;
}

export function ParetoChart({ data, tone, mappings, product, hasPhoto, onBarClick, detail, empty = null }: ParetoChartProps) {
  const { labels, counts } = pareto(data);
  const total = counts.reduce((sum, n) => sum + n, 0);
  if (total === 0) return <>{empty}</>;

  return (
    <ParetoRows
      tone={tone}
      rows={labels.map((label, i) => ({
        label,
        count: counts[i],
        percent: Math.round((counts[i] / total) * 100),
        hint: mappings && suspectLinesFor(label, mappings, product).join(', '),
        detail: detail?.(label),
        onClick: onBarClick && (() => onBarClick(label)),
        hasPhoto: hasPhoto?.(label),
      }))}
    />
  );
}
