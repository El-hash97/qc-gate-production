import type { EntryLog } from '@/lib/types';
import { PRODUCT_LINE_LABELS } from '@/lib/types';
import styles from './EntryLogList.module.css';

// Latest entry first; "No" is its place in the log, the number the Suspect
// Repair table refers to. onEdit (login only) adds a pencil per row to correct
// a mistyped entry.
export function EntryLogList({ logs, onEdit }: { logs: EntryLog[]; onEdit?: (log: EntryLog) => void }) {
  const slot = (log: EntryLog) => (log.group === 'shaft' ? 'Cavity' : 'Flask');
  const slots = [...new Set(logs.map(slot))].join(' / ');
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th>No</th><th>Jenis</th><th>Produk</th><th>Status</th><th>Lot</th><th>{slots}</th><th>Die</th><th>Pcs</th>
          {onEdit && <th aria-label="Edit" />}
        </tr>
      </thead>
      <tbody>
        {logs.map((log, i) => {
          const od = log.overDimensi;
          return (
            <tr key={i}>
              <td>{i + 1}</td>
              <td>
                {log.type}
                {od && (
                  <div className={styles.detail}>
                    Die Mould {od.dieMould}{od.coreCombo ? ` · Core ${od.coreCombo}` : ''} · F/R {od.position} · CC {od.crankCaseNo} · Slub/Wj {od.slubWjNo}
                  </div>
                )}
              </td>
              <td>{log.line ? PRODUCT_LINE_LABELS[log.line] : '—'}</td>
              <td className={log.kind === 'defect' ? styles.ng : styles.repair}>{log.kind === 'defect' ? 'NG' : 'Repair'}</td>
              <td>{log.lot || '—'}</td>
              <td>{log.flask || '—'}</td>
              <td>{log.die ?? '—'}</td>
              <td>{log.qty}</td>
              {onEdit && (
                <td>
                  <button
                    type="button"
                    className={styles.edit}
                    aria-label={`Edit ${log.type} Lot ${log.lot} / ${slot(log)} ${log.flask}`}
                    title="Edit entri"
                    onClick={() => onEdit(log)}
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
                      <path d="M4 20l1-5L16 4l4 4L9 19z" />
                    </svg>
                  </button>
                </td>
              )}
            </tr>
          );
        }).reverse()}
      </tbody>
    </table>
  );
}
