import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LineParetoChart } from '@/components/production/LineParetoChart';
import type { LineParetoBar } from '@/utils/defectLines';

const bars: LineParetoBar[] = [
  {
    line: 'Melting', total: 10, percent: 50,
    breakdown: [{ type: 'Gas Hole Cope', count: 7, percent: 70 }, { type: 'Kandama Front', count: 3, percent: 30 }],
  },
  { line: 'Moulding', total: 10, percent: 50, breakdown: [] },
  { line: 'Core Making', total: 0, percent: 0, breakdown: [] },
  { line: 'Finishing', total: 0, percent: 0, breakdown: [] },
];

describe('LineParetoChart', () => {
  it('keeps every line in its fixed order, zero ones included', () => {
    const { container } = render(<LineParetoChart bars={bars} />);
    const rows = [...container.querySelectorAll('ul')[0].children].map((li) => li.textContent);
    expect(rows.map((t) => t!.match(/^(Melting|Moulding|Core Making|Finishing)(\d+?)(50|0)%/)?.slice(1)))
      .toEqual([['Melting', '10', '50'], ['Moulding', '10', '50'], ['Core Making', '0', '0'], ['Finishing', '0', '0']]);
  });

  it('breaks a line down by contributing defect type, each with its own percent', () => {
    render(<LineParetoChart bars={bars} />);
    expect(screen.getByText('Gas Hole Cope: 7 pcs (70%)')).toBeInTheDocument();
    expect(screen.getByText('Kandama Front: 3 pcs (30%)')).toBeInTheDocument();
  });
});
