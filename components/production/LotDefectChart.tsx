import type { ReactNode } from 'react';
import { PRODUCT_LINE_LABELS, type EntryLog } from '@/lib/types';
import { lotDefectData } from '@/utils/charts';
import { DefectMatrix, type MatrixCell } from './DefectHeatmap';

// Lot x defect: same matrix as the flask one, so a lot that keeps failing reads
// as a red column. The cell's title lists the product, flask/cavity and qty of
// each entry behind it.
export function LotDefectChart({ logs, empty = null }: { logs: EntryLog[]; empty?: ReactNode }) {
  const { series } = lotDefectData(logs);
  const cells = new Map<string, MatrixCell>();
  for (const { line, points } of series) {
    for (const p of points) {
      const key = `${p.x}|${p.y}`;
      const cell = cells.get(key) ?? { row: p.x, col: String(p.y), v: 0, tip: `Lot ${p.y} · ${p.x}` };
      cell.v += p.qty;
      cell.tip += `\n${PRODUCT_LINE_LABELS[line]} · ${line <= 2 ? 'Flask' : 'Cavity'} ${p.flask}: ${p.qty} pcs`;
      cells.set(key, cell);
    }
  }
  if (cells.size === 0) return <>{empty}</>;
  const lots = [...new Set([...cells.values()].map((c) => Number(c.col)))].sort((a, b) => a - b).map(String);
  return <DefectMatrix colName="Lot" cols={lots} cells={[...cells.values()]} />;
}
