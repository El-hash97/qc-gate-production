import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { LotDefectChart } from '@/components/production/LotDefectChart';
import type { EntryLog } from '@/lib/types';

describe('LotDefectChart', () => {
  it('one column per lot in number order; same lot + defect add up, details in the title', () => {
    const logs: EntryLog[] = [
      { kind: 'defect', line: 4, type: 'Dross', qty: 2, lot: '20', flask: '3' },
      { kind: 'defect', line: 3, type: 'Dross', qty: 1, lot: '9', flask: '1-6' },
      { kind: 'repair', line: 1, type: 'Dross', qty: 1, lot: '20', flask: '2' },
    ];
    render(<LotDefectChart logs={logs} />);
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['Lot 9', 'Lot 20']);
    const cells = within(screen.getByRole('row', { name: /Dross/ })).getAllByRole('cell');
    expect(cells.map((c) => c.textContent)).toEqual(['1', '3']);
    expect(cells[1].title).toContain('Crankshaft · Cavity 3: 2 pcs');
    expect(cells[1].title).toContain('BC 1TR · Flask 2: 1 pcs');
  });

  it('shows `empty` when no log has a numeric lot', () => {
    render(<LotDefectChart logs={[{ kind: 'defect', line: 1, type: 'X', qty: 1, lot: 'n/a', flask: '1' }]} empty={<p>kosong</p>} />);
    expect(screen.getByText('kosong')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
