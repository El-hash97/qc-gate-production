'use client';

import { useMemo, type ReactNode } from 'react';
import { ParetoChart } from '@/components/production/ParetoChart';
import type { DefectLineMapping, DefectProduct, EntryLog } from '@/lib/types';
import { MIN_RUN, repairSuspects } from '@/utils/repairSuspect';
import styles from './RepairSuspectPanel.module.css';

// Repairs that keep coming back from one die + lot in a row point at a mould
// or core problem upstream: the totals, a Pareto per suspect line, and the runs.
export function RepairSuspectPanel({ logs, mappings, product, empty }: {
  logs: EntryLog[]; mappings: DefectLineMapping[]; product?: DefectProduct;
  // Shown instead of three zeros and an empty table when nothing repeats.
  empty: ReactNode;
}) {
  const s = useMemo(() => repairSuspects(logs, mappings, product), [logs, mappings, product]);

  return (
    <div className={styles.root}>
      {s.rows.length === 0 ? <div className={styles.empty}>{empty}</div> : (
        <div className={styles.body}>
          <div className={styles.kpis}>
            <div><b>{s.pcs}</b><span>pcs suspect</span></div>
            <div><b>{s.runs}</b><span>rangkaian</span></div>
            <div><b>{s.lines}</b><span>line</span></div>
          </div>
          <ParetoChart data={s.byLine} />
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Line suspect</th><th>Produk</th><th>Repair</th><th>Die</th><th>Lot</th>
                  <th>Input</th><th>Rangkaian</th><th>Pcs</th><th>Urutan log</th>
                </tr>
              </thead>
              <tbody>
                {s.rows.map((r) => (
                  <tr key={`${r.from}-${r.type}`}>
                    <td className={styles.line}>{r.lines.join(', ')}</td>
                    <td>{r.product}</td>
                    <td>{r.type}</td>
                    <td className={styles.num}>{r.die}</td>
                    <td className={styles.num}>{r.lot}</td>
                    <td className={styles.num}>{r.inputs}</td>
                    <td className={styles.num}>{r.runInputs} input</td>
                    <td className={styles.num}><b>{r.qty}</b></td>
                    <td className={styles.num}>{r.from === r.to ? r.from : `${r.from}–${r.to}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <details className={styles.rules}>
        <summary>Aturan deteksi</summary>
        Suspect bila ≥ {MIN_RUN} input repair berurutan punya No. Die, Lot, dan produk yang sama (jenis repair boleh beda).
        Hanya repair yang mencatat No. Die yang dihitung (Mejashi Bore, Camshaft); input lain di antaranya tidak memutus rangkaian.
        Line suspect diambil dari master data defect → line; repair yang belum dipetakan masuk &quot;Belum dipetakan&quot;.
      </details>
    </div>
  );
}
