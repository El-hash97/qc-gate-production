import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { vi } from 'vitest';
import { EntryLogList } from '@/components/production/EntryLogList';
import type { EntryLog } from '@/lib/types';

const rowsText = () => screen.getAllByRole('row').slice(1)
  .map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent));

describe('EntryLogList', () => {
  it('shows the product name for entries tagged with a line', () => {
    const logs: EntryLog[] = [
      { kind: 'defect', line: 1, group: 'bc', type: 'Gomi Cope', qty: 2, lot: 'L1', flask: 'F1' },
      { kind: 'repair', line: 3, group: 'shaft', type: 'Dakon', qty: 1, lot: 'L9', flask: 'F9' },
    ];
    render(<EntryLogList logs={logs} />);

    expect(screen.getByText('BC 1TR')).toBeInTheDocument();
    expect(screen.getByText('Camshaft')).toBeInTheDocument();
    // newest first; No is the place in the log
    expect(rowsText()).toEqual([
      ['2', 'Dakon', 'Camshaft', 'Repair', 'L9', 'F9', '—', '1'],
      ['1', 'Gomi Cope', 'BC 1TR', 'NG', 'L1', 'F1', '—', '2'],
    ]);
    expect(screen.getByRole('columnheader', { name: 'Flask / Cavity' })).toBeInTheDocument();
  });

  it('still renders entries with no line (legacy) without a product label', () => {
    const logs: EntryLog[] = [
      { kind: 'defect', type: 'Crack', qty: 1, lot: 'L2', flask: 'F2' },
    ];
    render(<EntryLogList logs={logs} />);

    expect(rowsText()).toEqual([['1', 'Crack', '—', 'NG', 'L2', 'F2', '—', '1']]);
    expect(screen.queryByText('BC 1TR')).not.toBeInTheDocument();
  });

  it('shows the die number of any entry that has one, a dash otherwise', () => {
    const logs: EntryLog[] = [
      { kind: 'repair', line: 1, group: 'bc', type: 'Dakon', qty: 1, lot: 'L1', flask: '1' },
      { kind: 'repair', line: 1, group: 'bc', type: 'Mejashi Bore 2', qty: 1, lot: 'L1', flask: '1', die: 3 },
    ];
    render(<EntryLogList logs={logs} />);
    expect(rowsText().map((cells) => cells[6])).toEqual(['3', '—']);
  });

  it('dashes for the lot and flask CASPER does not record', () => {
    render(<EntryLogList logs={[{ kind: 'defect', line: 1, group: 'bc', type: 'Crack', qty: 1, lot: '', flask: '' }]} />);
    expect(rowsText()[0].slice(4, 7)).toEqual(['—', '—', '—']);
  });

  it('shows no edit button unless onEdit is given (logged out)', () => {
    const logs: EntryLog[] = [{ kind: 'defect', line: 1, group: 'bc', type: 'Gomi Cope', qty: 2, lot: 'L1', flask: '1' }];
    render(<EntryLogList logs={logs} />);
    expect(screen.queryByRole('button', { name: /^Edit/ })).not.toBeInTheDocument();
  });

  it('hands the clicked entry to onEdit', () => {
    const logs: EntryLog[] = [
      { kind: 'defect', line: 1, group: 'bc', type: 'Gomi Cope', qty: 2, lot: 'L1', flask: '1' },
      { kind: 'repair', line: 2, group: 'bc', type: 'Dakon', qty: 1, lot: 'L2', flask: '3' },
    ];
    const onEdit = vi.fn();
    render(<EntryLogList logs={logs} onEdit={onEdit} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Dakon Lot L2 / Flask 3' }));
    expect(onEdit).toHaveBeenCalledWith(logs[1]);
  });
});
