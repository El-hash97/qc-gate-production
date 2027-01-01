import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HourlyTable } from '@/components/production/HourlyTable';

const factors = { av: 1, pe: 1, rq: 1, oee: 1 };

describe('HourlyTable', () => {
  it('renders rows sorted by hour', () => {
    render(<HourlyTable hourlyData={{ '15:00': { ok: 2, repair: 0, ng: 0 }, '07:00': { ok: 5, repair: 1, ng: 0 } }} />);
    const rows = screen.getAllByRole('row').slice(1); // skip header row
    expect(rows[0]).toHaveTextContent('07:00');
    expect(rows[1]).toHaveTextContent('15:00');
  });

  it('keeps a night shift in production order (20:00 onward, not wrapped to the top)', () => {
    render(
      <HourlyTable
        hourlyData={{
          '23:00': { ok: 1, repair: 0, ng: 0 },
          '00:00': { ok: 2, repair: 0, ng: 0 },
          '20:00': { ok: 3, repair: 0, ng: 0 },
          '21:00': { ok: 4, repair: 0, ng: 0 },
        }}
      />,
    );
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map((r) => r.textContent?.slice(0, 5))).toEqual(['20:00', '21:00', '23:00', '00:00']);
  });

  it('renders an empty body when there is no hourly data', () => {
    render(<HourlyTable hourlyData={{}} />);
    expect(screen.getAllByRole('row')).toHaveLength(1); // header row only
  });

  it('auto-generates a one-hour range in the Jam column when read-only', () => {
    render(<HourlyTable hourlyData={{ '07:00': { ok: 5, repair: 0, ng: 0 }, '23:00': { ok: 1, repair: 0, ng: 0 } }} />);
    // Row order isn't the point here (see the dedicated night-shift-order
    // test below) — just that each hour's default window renders correctly,
    // including the 23:00 -> 00:00 midnight wrap.
    expect(screen.getByRole('row', { name: /07:00/ })).toHaveTextContent('07:00–08:00');
    expect(screen.getByRole('row', { name: /23:00/ })).toHaveTextContent('23:00–00:00');
  });

  it('shows the stored window instead of the default when one is set', () => {
    render(
      <HourlyTable
        hourlyData={{ '12:00': { ok: 5, repair: 0, ng: 0 } }}
        hourlyWindow={{ '12:00': { start: '12:00', end: '12:45' } }}
      />,
    );
    expect(screen.getByRole('row', { name: /12:00/ })).toHaveTextContent('12:00–12:45');
  });

  it('commits an edited window once OK is pressed in the clock picker', async () => {
    const onWindowChange = vi.fn();
    render(
      <HourlyTable
        hourlyData={{ '07:00': { ok: 5, repair: 0, ng: 0 } }}
        editable
        onWindowChange={onWindowChange}
      />,
    );
    // default window is 07:00-08:00; open the "Jam selesai" clock and set it to 07:45.
    await userEvent.click(screen.getByRole('button', { name: 'Jam selesai (jam melingkar)' }));
    await userEvent.click(screen.getByRole('button', { name: 'Jam 7' }));
    await userEvent.click(screen.getByRole('button', { name: 'Menit 45' }));
    expect(onWindowChange).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'OK' }));
    expect(onWindowChange).toHaveBeenCalledWith('07:00', { start: '07:00', end: '07:45' });
  });

  it('leaves out the Plan/Actual and OEE columns when no factors are supplied', () => {
    render(<HourlyTable hourlyData={{ '07:00': { ok: 5, repair: 0, ng: 0 } }} hourlyPlan={{ '07:00': 72 }} />);
    for (const header of ['Plan', 'Actual', 'AV', 'OEE']) {
      expect(screen.queryByRole('columnheader', { name: header })).not.toBeInTheDocument();
    }
  });

  it('shows the formula Plan and the Actual total when factors are supplied', () => {
    render(
      <HourlyTable
        hourlyData={{ '07:00': { ok: 40, repair: 3, ng: 2 } }}
        hourlyPlan={{ '07:00': 72 }}
        oee={{ '07:00': factors }}
      />,
    );
    expect(screen.getByRole('columnheader', { name: 'Plan' })).toBeInTheDocument();
    const cells = within(screen.getByRole('row', { name: /07:00/ })).getAllByRole('cell');
    // Jam, OK, Repair, NG, Plan, Actual, Balance, AV, PE, RQ, OEE, Item Problem, Countermeasure
    expect(cells[4]).toHaveTextContent('72');
    expect(cells[5]).toHaveTextContent('45'); // 40 + 3 + 2
  });

  it('flags Balance only when the hour missed its Plan by more than 10%, never the running hour', () => {
    render(
      <HourlyTable
        hourlyData={{
          '07:00': { ok: 40, repair: 0, ng: 0 }, // 40 / 72 -> flagged
          '08:00': { ok: 66, repair: 0, ng: 0 }, // 66 / 72 = 92% -> plain
          '09:00': { ok: 10, repair: 0, ng: 0 }, // still running -> plain
        }}
        hourlyPlan={{ '07:00': 72, '08:00': 72, '09:00': 72 }}
        oee={{ '07:00': factors, '08:00': factors, '09:00': factors }}
        runningHour="09:00"
      />,
    );
    const rows = screen.getAllByRole('row').slice(1);
    const flagged = rows.map((r) => /rateBad/.test(within(r).getAllByRole('cell')[6].innerHTML));
    expect(flagged).toEqual([true, false, false]);
    expect(rows[2].className).toMatch(/running/);
  });

  it('marks OEE factors below 85% amber and below 60% red, and leaves the rest plain', () => {
    render(
      <HourlyTable
        hourlyData={{ '07:00': { ok: 40, repair: 0, ng: 0 } }}
        oee={{ '07:00': { av: 0.9, pe: 0.7, rq: 1, oee: 0.5 } }}
      />,
    );
    expect(screen.getByText('90%').className).not.toMatch(/rateWarn|rateBad/);
    expect(screen.getByText('70%').className).toMatch(/rateWarn/);
    expect(screen.getByText('50%').className).toMatch(/rateBad/);
  });

  it('an hour still to run shows its Plan and dashes, not zeros', () => {
    render(
      <HourlyTable
        hourlyData={{ '07:00': { ok: 0, repair: 0, ng: 0 } }}
        hourlyPlan={{ '07:00': 72 }}
        oee={{}}
      />,
    );
    const cells = within(screen.getByRole('row', { name: /07:00/ })).getAllByRole('cell').map((c) => c.textContent);
    expect(cells).toEqual(['07:00–08:00', '—', '—', '—', '72', '—', '—', '—', '—', '—', '—', '—', '—']);
  });

  it('adds a "/ N%" suffix to Actual only when the hour missed its Plan', () => {
    render(
      <HourlyTable
        hourlyData={{
          '07:00': { ok: 40, repair: 0, ng: 0 }, // 40/72 = 56% -> missed
          '08:00': { ok: 72, repair: 0, ng: 0 }, // met exactly -> no suffix
          '09:00': { ok: 80, repair: 0, ng: 0 }, // exceeded -> no suffix
        }}
        hourlyPlan={{ '07:00': 72, '08:00': 72, '09:00': 72 }}
        oee={{ '07:00': factors, '08:00': factors, '09:00': factors }}
      />,
    );
    const rows = screen.getAllByRole('row').slice(1);
    const actual = (i: number) => within(rows[i]).getAllByRole('cell')[5];
    expect(actual(0)).toHaveTextContent('40 / 56%');
    expect(actual(1)).toHaveTextContent('72');
    expect(actual(1).textContent).not.toContain('/');
    expect(actual(2)).toHaveTextContent('80');
    expect(actual(2).textContent).not.toContain('/');
  });

  it('shows Balance = Actual − Plan, signed, right after Actual', () => {
    render(
      <HourlyTable
        hourlyData={{
          '07:00': { ok: 40, repair: 0, ng: 0 }, // 40 − 72 -> -32
          '08:00': { ok: 72, repair: 0, ng: 0 }, // met exactly -> 0
          '09:00': { ok: 70, repair: 6, ng: 4 }, // 80 − 72 -> +8
        }}
        hourlyPlan={{ '07:00': 72, '08:00': 72, '09:00': 72 }}
        oee={{ '07:00': factors, '08:00': factors, '09:00': factors }}
      />,
    );
    const headers = screen.getAllByRole('columnheader').map((th) => th.textContent);
    expect(headers.indexOf('Balance')).toBe(headers.indexOf('Actual') + 1);
    const rows = screen.getAllByRole('row').slice(1);
    const balance = (i: number) => within(rows[i]).getAllByRole('cell')[6];
    expect(balance(0)).toHaveTextContent('-32');
    expect(balance(1)).toHaveTextContent(/^0$/);
    expect(balance(2)).toHaveTextContent('+8');
  });

  it('shows a dash for Balance when the hour has no Plan', () => {
    render(
      <HourlyTable
        hourlyData={{ '07:00': { ok: 10, repair: 0, ng: 0 } }}
        hourlyPlan={{}}
        oee={{ '07:00': factors }}
      />,
    );
    const cell = within(screen.getByRole('row', { name: /07:00/ })).getAllByRole('cell')[6];
    expect(cell).toHaveTextContent('—');
  });

  it('shows the Actual total alone when there is no Plan to compare against', () => {
    render(
      <HourlyTable
        hourlyData={{ '07:00': { ok: 10, repair: 0, ng: 0 } }}
        hourlyPlan={{}}
        oee={{ '07:00': factors }}
      />,
    );
    const cell = within(screen.getByRole('row', { name: /07:00/ })).getAllByRole('cell')[5];
    expect(cell).toHaveTextContent('10');
    expect(cell.textContent).not.toContain('/');
  });

  it('renders AV/PE/RQ/OEE as percentages when factors are supplied', () => {
    render(
      <HourlyTable
        hourlyData={{ '07:00': { ok: 60, repair: 8, ng: 4 } }}
        oee={{ '07:00': { av: 1, pe: 0.8333, rq: 0.8333, oee: 0.6944 } }}
      />,
    );
    for (const header of ['AV', 'PE', 'RQ', 'OEE']) {
      expect(screen.getByRole('columnheader', { name: header })).toBeInTheDocument();
    }
    const row = screen.getByRole('row', { name: /07:00/ });
    expect(row).toHaveTextContent('100%');
    expect(row).toHaveTextContent('83%');
    expect(row).toHaveTextContent('69%');
  });

  it('shows a dash in Item Problem/Countermeasure for an hour with no line stops', () => {
    render(<HourlyTable hourlyData={{ '07:00': { ok: 5, repair: 0, ng: 0 } }} />);
    const cells = within(screen.getByRole('row', { name: /07:00/ })).getAllByRole('cell');
    expect(cells[cells.length - 2]).toHaveTextContent('—');
    expect(cells[cells.length - 1]).toHaveTextContent('—');
  });

  it("shows a line stop's problem and countermeasure under its hour", () => {
    render(
      <HourlyTable
        hourlyData={{ '07:00': { ok: 5, repair: 0, ng: 0 } }}
        lineStopsByHour={{
          '07:00': [{ start: '07:10', end: '07:20', problem: 'Ganti tooling', countermeasure: 'Cek berkala', category: 'AV' }],
        }}
      />,
    );
    const cells = within(screen.getByRole('row', { name: /07:00/ })).getAllByRole('cell');
    expect(cells[cells.length - 2]).toHaveTextContent('Ganti tooling');
    expect(cells[cells.length - 1]).toHaveTextContent('Cek berkala');
  });

  it('joins multiple line stops in the same hour with "; "', () => {
    render(
      <HourlyTable
        hourlyData={{ '07:00': { ok: 5, repair: 0, ng: 0 } }}
        lineStopsByHour={{
          '07:00': [
            { start: '07:00', end: '07:10', problem: 'A', countermeasure: 'CM A', category: 'AV' },
            { start: '07:20', end: '07:30', problem: 'B', category: 'PE' },
          ],
        }}
      />,
    );
    const cells = within(screen.getByRole('row', { name: /07:00/ })).getAllByRole('cell');
    expect(cells[cells.length - 2]).toHaveTextContent('A; B');
    expect(cells[cells.length - 1]).toHaveTextContent('CM A; —');
  });

  it('does not show a pin toggle when read-only', () => {
    render(<HourlyTable hourlyData={{ '07:00': { ok: 5, repair: 0, ng: 0 } }} />);
    expect(screen.queryByRole('button', { name: /jam 07:00/i })).not.toBeInTheDocument();
  });

  it('shows a pin toggle per row when editable and onPinHour is supplied', () => {
    render(
      <HourlyTable
        hourlyData={{ '07:00': { ok: 5, repair: 0, ng: 0 } }}
        editable
        onPinHour={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Arahkan input manual ke jam 07:00' })).toBeInTheDocument();
  });

  it("calls onPinHour with the row's hour when its toggle is clicked", async () => {
    const onPinHour = vi.fn();
    render(
      <HourlyTable
        hourlyData={{ '07:00': { ok: 5, repair: 0, ng: 0 } }}
        editable
        onPinHour={onPinHour}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Arahkan input manual ke jam 07:00' }));
    expect(onPinHour).toHaveBeenCalledWith('07:00');
  });

  it('shows the pinned row\'s toggle as active, with an "off" label', () => {
    render(
      <HourlyTable
        hourlyData={{ '07:00': { ok: 5, repair: 0, ng: 0 } }}
        editable
        onPinHour={vi.fn()}
        pinnedHour="07:00"
      />,
    );
    const button = screen.getByRole('button', { name: 'Matikan input manual ke jam 07:00' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
  });
});
