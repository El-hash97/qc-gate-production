import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const chartSpy = vi.fn();
vi.mock('react-chartjs-2', () => ({
  Chart: (props: any) => { chartSpy(props); return <div data-testid="chart" />; },
}));
vi.mock('@/lib/chartSetup', () => ({}));

import { HourlyOeeChart } from '@/components/production/HourlyOeeChart';

const oee = {
  '09:00': { av: 1, pe: 0.9, rq: 1, oee: 0.9 },
  '10:00': { av: 0.5, pe: 1, rq: 0.8, oee: 0.4 },
  '11:00': { av: 1, pe: 0.8, rq: 1, oee: 0.8 },
};

describe('HourlyOeeChart', () => {
  beforeEach(() => chartSpy.mockClear());

  it('plots OEE over every hour of the shift, gaps for hours without data', () => {
    render(<HourlyOeeChart oee={oee} hours={['08:00', '09:00', '10:00', '11:00', '12:00']} />);
    const [props] = chartSpy.mock.calls[0];
    expect(props.data.labels).toEqual(['08:00', '09:00', '10:00', '11:00', '12:00']);
    expect(props.data.datasets).toHaveLength(1);
    expect(props.data.datasets[0].data).toEqual([null, 90, 40, 80, null]);
    expect(props.options.plugins.tooltip.callbacks.afterBody([{ dataIndex: 2 }])).toEqual(['AV 50%', 'PE 100%', 'RQ 80%']);
  });

  it('labels only the worst hour below the limit and the latest one', () => {
    render(<HourlyOeeChart oee={oee} />);
    const { display } = chartSpy.mock.calls[0][0].options.plugins.datalabels;
    expect([0, 1, 2].map((dataIndex) => display({ dataIndex }))).toEqual([false, true, true]);
  });

  it('locks the y-axis to 0-100%', () => {
    render(<HourlyOeeChart oee={oee} />);
    const [props] = chartSpy.mock.calls[0];
    expect(props.options.scales.y).toMatchObject({ min: 0, max: 100 });
    expect(props.options.scales.x.offset).toBe(true);
    expect(props.options.clip).toBe(false);
  });

  it("shows the shift's AV/PE/RQ beside the small charts, dashes before there is data", () => {
    const { rerender } = render(<HourlyOeeChart oee={oee} shift={{ av: 0.83, pe: 0.9, rq: 0.93, oee: 0.7 }} />);
    for (const value of ['83%', '90%', '93%']) expect(screen.getByText(value)).toBeInTheDocument();
    rerender(<HourlyOeeChart oee={{}} />);
    expect(screen.getAllByText('—')).toHaveLength(3);
  });
});
