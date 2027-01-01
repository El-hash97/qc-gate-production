'use client';

import '@/lib/chartSetup';
import { Chart } from 'react-chartjs-2';
import type { HourlySnapshot } from '@/lib/types';
import { hourlySeries } from '@/utils/charts';
import { useChartTheme } from '@/hooks/useTheme';

interface HourlyChartProps {
  hourlyData: Record<string, HourlySnapshot>;
  // Per-hour production target (pcs), keyed "HH:00" — the formula plan from the
  // Hourly table. A short mark per hour; a dashed outline while it hasn't run.
  hourlyTarget?: Record<string, number>;
  // The hour the clock is in ("14:00") on a live shift.
  runningHour?: string;
  // Wait For Judgement pcs: in the total but in no hour, so the running total
  // under the axis says how many are missing from it.
  wait?: number;
}

// Below this width the running total no longer fits under each hour.
const MIN_CUMULATIVE_WIDTH = 520;

// Dashed outline of the plan for the hours still to run, and the "Kum" row label.
const planOutline = {
  id: 'planOutline',
  beforeDatasetsDraw(chart: any, _args: unknown, opts: any) {
    const { ctx, scales: { x, y } } = chart;
    ctx.save();
    ctx.strokeStyle = opts.line;
    ctx.setLineDash([3, 3]);
    chart.getDatasetMeta(0).data.forEach((bar: any, i: number) => {
      const plan = opts.outline[i];
      if (!plan) return;
      const top = y.getPixelForValue(plan);
      ctx.strokeRect(bar.x - bar.width / 2, top, bar.width, y.getPixelForValue(0) - top);
    });
    if (opts.cumulative && chart.width >= MIN_CUMULATIVE_WIDTH) {
      ctx.fillStyle = opts.tick;
      ctx.font = `11px ${chart.options.font.family}`;
      ctx.textBaseline = 'bottom';
      ctx.fillText('Kum', 0, x.bottom - 1);
    }
    ctx.restore();
  },
};

export function HourlyChart({ hourlyData, hourlyTarget = {}, runningHour, wait = 0 }: HourlyChartProps) {
  const { hours, ok, repair, ng, cumulative } = hourlySeries(hourlyData);
  const ct = useChartTheme();

  const plan = hours.map((h) => hourlyTarget[h] || 0);
  const made = hours.map((_, i) => ok[i] + repair[i] + ng[i]);
  const running = runningHour ? hours.indexOf(runningHour) : -1;
  // Hours after the last one with pieces (and after the clock) are still to run.
  const lastMade = made.map((n) => n > 0).lastIndexOf(true);
  const last = Math.max(lastMade, running);
  const outline = plan.map((p, i) => (i > last || i === running || lastMade < 0 ? p : 0));
  const planMark = plan.map((p, i) => (p && i <= last && lastMade >= 0 ? p : null));

  const tick = (i: number): string | string[] => {
    if (lastMade < 0) return hours[i];
    const note = wait > 0 ? `+ ${wait} Wait` : '';
    if (i <= lastMade) return [hours[i], `${cumulative[i]}${i === lastMade && i === hours.length - 1 ? ` ${note}` : ''}`];
    return [hours[i], i === lastMade + 1 ? note : ''];
  };

  const bar = (label: string, data: number[], color: string) => ({
    type: 'bar' as const, label, data, backgroundColor: color, stack: 'h', order: 2,
    maxBarThickness: 26, categoryPercentage: 0.9, barPercentage: 0.8,
    // 1px of card colour between the segments of a stack
    borderColor: ct.card, borderSkipped: false as const, borderWidth: { top: 0, right: 0, bottom: 1, left: 0 },
  });

  const datasets: any[] = [bar('OK', ok, ct.ok), bar('Repair', repair, ct.repair), bar('NG', ng, ct.ng)];
  if (planMark.some((v) => v !== null)) {
    datasets.push({
      type: 'line' as const, label: 'Plan', data: planMark, order: 1,
      showLine: false, pointStyle: 'line', borderColor: ct.label, pointBorderWidth: 2,
      pointRadius: (c: any) => Math.min(17, ((c.chart.chartArea?.width ?? 0) / hours.length) * 0.45),
      pointHoverRadius: 17,
    });
  }

  return (
    <Chart
      type="bar"
      data={{ labels: hours, datasets }}
      plugins={[planOutline]}
      options={{
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          datalabels: { display: false },
          tooltip: {
            filter: (item: any) => made[item.dataIndex] > 0,
            callbacks: {
              footer: (items: any) => (items[0] ? `Actual ${made[items[0].dataIndex]} · Kum ${cumulative[items[0].dataIndex]}` : ''),
            },
          },
          planOutline: { outline, line: ct.line, tick: ct.tick, cumulative: lastMade >= 0 },
        } as any,
        scales: {
          x: {
            stacked: true,
            grid: { display: false },
            border: { display: false },
            ticks: {
              color: (c: any) => (c.tick?.value === running ? ct.accent : ct.tick),
              maxRotation: 0,
              callback(this: any, value: string | number) {
                return this.chart.width < MIN_CUMULATIVE_WIDTH ? hours[Number(value)] : tick(Number(value));
              },
            },
          },
          y: {
            stacked: true,
            beginAtZero: true,
            suggestedMax: Math.max(10, ...plan),
            border: { display: false },
            grid: { color: ct.grid },
            ticks: { color: ct.tick, precision: 0, maxTicksLimit: 6, padding: 8 },
          },
        },
      }}
    />
  );
}
