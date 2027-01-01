import type { ReactNode } from 'react';
import type { EntryLog } from '@/lib/types';
import { flaskTypeMatrix, cavityTypeMatrix, type FlaskMatrix } from '@/utils/charts';
import styles from './DefectHeatmap.module.css';

export interface MatrixCell { row: string; col: string; v: number; tip: string }

// Defect types down, flask / cavity / lot across, pcs in the cell. Three fixed
// steps (1, 2, 3+) instead of a scale to the maximum: one piece looks the same
// on a quiet shift as on a bad one.
export function DefectMatrix({ cols, cells, colName }: { cols: string[]; cells: MatrixCell[]; colName: string }) {
  const totals = new Map<string, number>();
  for (const c of cells) totals.set(c.row, (totals.get(c.row) ?? 0) + c.v);
  const rows = [...totals.keys()].sort((a, b) => totals.get(b)! - totals.get(a)!);
  const byKey = new Map(cells.map((c) => [`${c.row}|${c.col}`, c]));

  return (
    // Many lots scroll sideways rather than squeeze until the headers touch.
    <table className={styles.matrix} style={{ minWidth: 122 + cols.length * 40 }}>
      <thead>
        <tr><td />{cols.map((c) => <th key={c} scope="col">{colName} {c}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row}>
            <th scope="row" title={row}>{row}</th>
            {cols.map((col) => {
              const cell = byKey.get(`${row}|${col}`);
              return <td key={col} data-tier={cell && Math.min(cell.v, 3)} title={cell?.tip}>{cell?.v}</td>;
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function FlaskTable({ matrix, colName, empty }: { matrix: FlaskMatrix; colName: string; empty: ReactNode }) {
  // An entry without a flask number (CASPER doesn't record one) has no column.
  const cells = matrix.cells.filter((c) => c.y.trim());
  if (cells.length === 0) return <>{empty}</>;
  return (
    <DefectMatrix
      colName={colName}
      cols={matrix.flasks.filter((f) => f.trim())}
      cells={cells.map((c) => ({
        row: c.x, col: c.y, v: c.v,
        tip: `${colName} ${c.y} · ${c.x}: ${c.v} pcs${c.lots.length ? ` · Lot ${c.lots.join(', ')}` : ''}`,
      }))}
    />
  );
}

// variant: 'flask' (Block Cylinder), 'cavity' (Camshaft/Crankshaft, 1..8), or
// 'both' — the "Semua" view: flask x defect (BC logs) above cavity x defect
// (shaft logs).
export function DefectHeatmap({ logs, variant, empty = null }: {
  logs: EntryLog[];
  variant: 'flask' | 'cavity' | 'both';
  empty?: ReactNode;
}) {
  if (variant === 'flask') return <FlaskTable matrix={flaskTypeMatrix(logs)} colName="Flask" empty={empty} />;
  if (variant === 'cavity') return <FlaskTable matrix={cavityTypeMatrix(logs)} colName="Cavity" empty={empty} />;

  const bc = flaskTypeMatrix(logs.filter((log) => (log.group ?? 'bc') !== 'shaft'));
  const shaft = cavityTypeMatrix(logs.filter((log) => log.group === 'shaft'));
  if (![...bc.cells, ...shaft.cells].some((c) => c.y.trim())) return <>{empty}</>;
  const none = <div className={styles.none}>Belum ada entri</div>;
  return (
    <div className={styles.both}>
      <div><div className={styles.caption}>Flask (BC)</div><FlaskTable matrix={bc} colName="Flask" empty={none} /></div>
      <div><div className={styles.caption}>Cavity (Cam / Crank)</div><FlaskTable matrix={shaft} colName="Cavity" empty={none} /></div>
    </div>
  );
}
