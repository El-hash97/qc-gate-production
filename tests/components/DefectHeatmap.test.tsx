import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { DefectHeatmap } from '@/components/production/DefectHeatmap';
import type { EntryLog } from '@/lib/types';

const bc: EntryLog = { kind: 'defect', group: 'bc', type: 'Dross', qty: 3, lot: 'L1', flask: '2' };
const shaft: EntryLog = { kind: 'defect', group: 'shaft', type: 'Kake', qty: 1, lot: 'L2', flask: '1-6' };
const cellsOf = (defect: string) => within(screen.getByRole('row', { name: new RegExp(defect) })).getAllByRole('cell');

describe('DefectHeatmap', () => {
  it('flask variant: defects down, flasks 1..5 across, pcs in the cell', () => {
    render(<DefectHeatmap logs={[bc]} variant="flask" />);
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent))
      .toEqual(['Flask 1', 'Flask 2', 'Flask 3', 'Flask 4', 'Flask 5']);
    expect(cellsOf('Dross').map((c) => c.textContent)).toEqual(['', '3', '', '', '']);
    expect(cellsOf('Dross')[1]).toHaveAttribute('title', 'Flask 2 · Dross: 3 pcs · Lot L1');
  });

  it('cavity variant: a range entry lights every cavity in 1..6', () => {
    render(<DefectHeatmap logs={[shaft]} variant="cavity" />);
    expect(cellsOf('Kake').map((c) => c.textContent)).toEqual(['1', '1', '1', '1', '1', '1', '', '']);
  });

  it('steps the colour at 1, 2 and 3+ pcs, worst defect on top', () => {
    const logs = [{ ...bc, type: 'Kake', qty: 1 }, { ...bc, type: 'Crack', qty: 2 }, { ...bc, qty: 9 }];
    render(<DefectHeatmap logs={logs} variant="flask" />);
    expect(screen.getAllByRole('rowheader').map((th) => th.textContent)).toEqual(['Dross', 'Crack', 'Kake']);
    expect(['Dross', 'Crack', 'Kake'].map((d) => cellsOf(d)[1].dataset.tier)).toEqual(['3', '2', '1']);
  });

  it('both variant: splits the frame into two matrices (flask BC + cavity shaft)', () => {
    render(<DefectHeatmap logs={[bc, shaft]} variant="both" />);
    expect(screen.getByText('Flask (BC)')).toBeInTheDocument();
    expect(screen.getByText('Cavity (Cam / Crank)')).toBeInTheDocument();
    expect(screen.getAllByRole('table')).toHaveLength(2);
  });

  it('shows `empty` instead of a blank column when no entry has a flask number', () => {
    render(<DefectHeatmap logs={[{ ...bc, flask: '' }]} variant="flask" empty={<p>kosong</p>} />);
    expect(screen.getByText('kosong')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
