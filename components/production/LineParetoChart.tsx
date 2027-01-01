import type { LineParetoBar } from '@/utils/defectLines';
import { ParetoRows } from './ParetoChart';

// One row per foundry process line. Unlike ParetoChart the lines and their
// order never change, so a line with no defect still shows its 0. Clicking a
// row opens the defect types behind it.
export function LineParetoChart({ bars }: { bars: LineParetoBar[] }) {
  return (
    <ParetoRows
      rows={bars.map((b) => ({
        label: b.line,
        count: b.total,
        percent: b.percent,
        detail: b.breakdown.map((item) => `${item.type}: ${item.count} pcs (${item.percent}%)`),
      }))}
    />
  );
}
