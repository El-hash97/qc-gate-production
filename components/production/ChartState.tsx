import styles from './ChartState.module.css';

export type StateIcon = 'chart' | 'check' | 'off';
export interface EmptyInfo { icon: StateIcon; title: string; sub?: string }

const PATHS: Record<StateIcon, string> = {
  chart: 'M6 19v-7M12 19V5M18 19v-4',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  off: 'M4 4l16 16M8.5 14.5a5 5 0 017 0M5 11a10 10 0 015-2.7M14.5 8.4A10 10 0 0119 11M12 18.5h.01',
};

// A panel with nothing to plot says why: no data yet ("chart"), good news such
// as zero NG ("check"), or a source that can't be read ("off"). Never fake bars.
export function EmptyState({ icon, title, sub }: EmptyInfo) {
  return (
    <div className={styles.empty}>
      <div className={styles.emptyBox}>
        <span className={styles.icon} data-icon={icon}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={PATHS[icon]} />
          </svg>
        </span>
        <span>{title}</span>
        {sub && <small>{sub}</small>}
      </div>
    </div>
  );
}

const BARS = [52, 72, 64, 82, 58, 24, 68, 46, 66, 56, 74, 50, 62];
const ROWS = [40, 100, 34, 76, 44, 58, 30, 42];

// First load only. Grey shapes with no numbers, so nobody reads them as data.
export function Skeleton({ bars = false }: { bars?: boolean }) {
  return (
    <div className={bars ? `${styles.skeleton} ${styles.skeletonBars}` : styles.skeleton} aria-hidden="true">
      {(bars ? BARS : ROWS).map((n, i) => <i key={i} style={bars ? { height: `${n}%` } : { width: `${n}%` }} />)}
    </div>
  );
}
