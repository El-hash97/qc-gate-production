import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LineStopTable } from '@/components/production/LineStopTable';
import type { LineStop } from '@/lib/types';

describe('LineStopTable', () => {
  it('with no stops: nothing recorded yet, or good news once the shift has produced', () => {
    const { rerender } = render(<LineStopTable stops={[]} />);
    expect(screen.getByText('Belum ada line stop')).toBeInTheDocument();
    rerender(<LineStopTable stops={[]} clean />);
    expect(screen.getByText('Tidak ada line stop')).toBeInTheDocument();
  });

  it('puts the ongoing stop first, then the latest', () => {
    const stops: LineStop[] = [
      { start: '08:00', problem: 'Masih berhenti', category: 'AV' },
      { start: '09:00', end: '09:10', problem: 'Lama', category: 'AV' },
      { start: '10:00', end: '10:10', problem: 'Baru', category: 'PE' },
    ];
    render(<LineStopTable stops={stops} now={new Date('2026-10-19T10:30:00')} />);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent!.match(/Masih berhenti|Lama|Baru/)![0]))
      .toEqual(['Masih berhenti', 'Baru', 'Lama']);
  });

  it('renders one row per stop with waktu, countermeasure, durasi and category, and no total row', () => {
    const stops: LineStop[] = [
      { start: '08:00', end: '08:45', problem: 'Ganti tooling', countermeasure: 'Cek berkala', category: 'AV' },
    ];
    const { container } = render(<LineStopTable stops={stops} />);

    expect(container.textContent).toContain('08:00–08:45');
    expect(container.textContent).toContain('45m');
    expect(screen.getByText('Ganti tooling')).toBeInTheDocument();
    expect(container.textContent).toContain('Cek berkala');
    expect(screen.getByText('AV')).toBeInTheDocument();
    expect(screen.queryByText('Total')).not.toBeInTheDocument();
  });

  it('says so when a stop has no countermeasure recorded', () => {
    const stops: LineStop[] = [{ start: '08:00', end: '08:45', problem: 'Ganti tooling', category: 'AV' }];
    render(<LineStopTable stops={stops} />);
    expect(screen.getByText(/tanpa countermeasure/)).toBeInTheDocument();
  });

  it('adds a Total footer summing duration when more than one stop', () => {
    const stops: LineStop[] = [
      { start: '08:00', end: '08:30', problem: 'A', category: 'AV' },
      { start: '13:00', end: '14:15', problem: 'B', category: 'PE' },
    ];
    render(<LineStopTable stops={stops} />);

    expect(screen.getByText('Total')).toBeInTheDocument();
    expect(screen.getByText('1j 45m')).toBeInTheDocument();
  });

  it('an ongoing stop (no end yet) shows when it began and counts to `now`', () => {
    const now = new Date('2026-10-19T08:30:00');
    render(<LineStopTable stops={[{ start: '08:00', problem: 'Belum kelar', category: 'PE' }]} now={now} />);
    expect(screen.getByText(/Sejak 08:00/)).toBeInTheDocument();
    expect(screen.getByText('30m')).toBeInTheDocument();
  });
});
