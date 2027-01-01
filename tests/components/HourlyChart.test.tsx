import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';

const chartSpy = vi.fn();
vi.mock('react-chartjs-2', () => ({
  Chart: (props: any) => { chartSpy(props); return <div data-testid="chart" />; },
}));
vi.mock('@/lib/chartSetup', () => ({}));

import { HourlyChart } from '@/components/production/HourlyChart';

const none = { ok: 0, repair: 0, ng: 0 };
const hourly = { '09:00': { ok: 8, repair: 1, ng: 1 }, '10:00': { ok: 6, repair: 0, ng: 0 }, '11:00': none, '13:00': none };
const target = { '09:00': 40, '10:00': 45, '11:00': 45, '13:00': 45 };

function chart(ui: JSX.Element) {
  chartSpy.mockClear();
  render(ui);
  const props = chartSpy.mock.calls[0][0];
  const byLabel = Object.fromEntries(props.data.datasets.map((d: any) => [d.label, d.data]));
  const ticks = (width: number) => props.data.labels.map((_: string, i: number) =>
    props.options.scales.x.ticks.callback.call({ chart: { width } }, i));
  return { props, byLabel, ticks, outline: props.options.plugins.planOutline.outline };
}

describe('HourlyChart', () => {
  beforeEach(() => chartSpy.mockClear());

  it('stacks OK/Repair/NG on the real hours only, with the running total under each hour', () => {
    const { props, byLabel, ticks } = chart(<HourlyChart hourlyData={hourly} />);
    expect(props.data.labels).toEqual(['09:00', '10:00', '11:00', '13:00']);
    expect(byLabel).toEqual({ OK: [8, 6, 0, 0], Repair: [1, 0, 0, 0], NG: [1, 0, 0, 0] });
    expect(ticks(900)).toEqual([['09:00', '10'], ['10:00', '16'], ['11:00', ''], ['13:00', '']]);
    expect(ticks(300)).toEqual(['09:00', '10:00', '11:00', '13:00']); // phone: hours only
  });

  it('marks the plan of hours that ran and outlines the ones still to run', () => {
    const { byLabel, outline } = chart(<HourlyChart hourlyData={hourly} hourlyTarget={target} />);
    expect(byLabel.Plan).toEqual([40, 45, null, null]);
    expect(outline).toEqual([0, 0, 45, 45]);
  });

  it('the running hour is outlined: its plan covers the full hour', () => {
    const { outline, byLabel } = chart(<HourlyChart hourlyData={hourly} hourlyTarget={target} runningHour="10:00" />);
    expect(outline).toEqual([0, 45, 45, 45]);
    expect(byLabel.Plan).toEqual([40, 45, null, null]);
  });

  it('before production: hours already past keep their plan outline', () => {
    const { outline } = chart(<HourlyChart hourlyData={{ '09:00': none, '10:00': none }} hourlyTarget={target} runningHour="10:00" />);
    expect(outline).toEqual([40, 45]);
  });

  it('before production: plan outlines only, no running total', () => {
    const { byLabel, outline, ticks } = chart(<HourlyChart hourlyData={{ '09:00': none, '10:00': none }} hourlyTarget={target} />);
    expect(byLabel.Plan).toBeUndefined();
    expect(outline).toEqual([40, 45]);
    expect(ticks(900)).toEqual(['09:00', '10:00']);
  });

  it('says how many pcs still wait for judgement after the last running total', () => {
    expect(chart(<HourlyChart hourlyData={hourly} wait={4} />).ticks(900)[2]).toEqual(['11:00', '+ 4 Wait']);
    const full = { '09:00': hourly['09:00'] };
    expect(chart(<HourlyChart hourlyData={full} wait={4} />).ticks(900)).toEqual([['09:00', '10 + 4 Wait']]);
  });
});
