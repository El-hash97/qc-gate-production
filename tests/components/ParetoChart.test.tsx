import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ParetoChart } from '@/components/production/ParetoChart';

describe('ParetoChart', () => {
  it('ranks the types, biggest first, with pcs and share of the total', () => {
    render(<ParetoChart data={{ 'Gomi Drag': 2, Kake: 6 }} />);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Kake675%', 'Gomi Drag225%']);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('names the suspect line next to the count', () => {
    render(<ParetoChart data={{ 'Gas Hole Cope': 1 }} mappings={[{ id: 1, line: 'Melting', defectName: 'Gas Hole', product: 'bc' }]} />);
    expect(screen.getByText('Melting')).toBeInTheDocument();
  });

  it('shows `empty` and no bar when there is no data', () => {
    render(<ParetoChart data={{}} onBarClick={vi.fn()} empty={<p>kosong</p>} />);
    expect(screen.getByText('kosong')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('with onBarClick every row is a button that says whether a photo exists', async () => {
    const onBarClick = vi.fn();
    render(<ParetoChart data={{ Kake: 6, 'Gomi Drag': 2 }} hasPhoto={(t) => t === 'Kake'} onBarClick={onBarClick} />);
    expect(screen.getByRole('button', { name: 'Kake, 6 pcs, lihat foto' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Gomi Drag, 2 pcs, tambah foto' }));
    expect(onBarClick).toHaveBeenCalledWith('Gomi Drag');
  });

  it('lists the breakdown of a row that has one', () => {
    render(<ParetoChart data={{ 'Die 3': 2 }} detail={() => ['F/R F · CC 2: 2 pcs']} />);
    expect(screen.getByText('F/R F · CC 2: 2 pcs')).toBeInTheDocument();
  });
});
