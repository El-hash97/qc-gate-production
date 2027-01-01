import type { LineStop } from '@/lib/types';
import { stopDuration, stopLabel, totalLineStopMinutes, formatDuration } from '@/utils/lineStop';
import { stationTitle } from '@/utils/workflowCards';
import { EmptyState } from './ChartState';
import styles from './LineStopTable.module.css';

// Stops still going on first (they need someone now), then the latest.
// `clean`: the shift has produced, so an empty list is good news.
export function LineStopTable({ stops = [], now = null, clean = false }: { stops?: LineStop[]; now?: Date | null; clean?: boolean }) {
  if (stops.length === 0) {
    return clean
      ? <EmptyState icon="check" title="Tidak ada line stop" />
      : <EmptyState icon="chart" title="Belum ada line stop" sub="Dicatat dari menu Input" />;
  }

  // An archived record has no `now`: its stops are all closed, so the clock
  // only backgrounds an ongoing stop's duration (if any slipped through).
  const clock = now ?? new Date();
  const ordered = [...stops].reverse().sort((a, b) => Number(!!a.end) - Number(!!b.end));

  return (
    <div className={styles.root}>
      <ul className={styles.list}>
        {ordered.map((s, i) => (
          <li key={i} className={s.end ? styles.stop : styles.ongoing}>
            <div className={styles.text}>
              <div className={styles.problem}>
                <span>{s.problem}</span>
                <span className={styles.tag}>{s.category}{s.station && ` · ${stationTitle(s.station)}`}</span>
              </div>
              <div className={styles.meta}>{s.end ? stopLabel(s) : `Sejak ${s.start}`} · {s.countermeasure || 'tanpa countermeasure'}</div>
            </div>
            <b>{formatDuration(stopDuration(s, clock))}</b>
          </li>
        ))}
      </ul>
      {stops.length > 1 && (
        <div className={styles.total}><span>Total</span><b>{formatDuration(totalLineStopMinutes(stops, clock))}</b></div>
      )}
    </div>
  );
}
