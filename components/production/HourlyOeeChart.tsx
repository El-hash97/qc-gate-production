'use client';

import '@/lib/chartSetup';
import { Chart } from 'react-chartjs-2';
import type { OeeBreakdown } from '@/utils/oee';
import { toPercent } from '@/utils/oee';
import { hourlyOeeSeries } from '@/utils/charts';
import { useChartTheme } from '@/hooks/useTheme';
import { OEE_LIMIT } from './OeeCard';
import styles from './HourlyOeeChart.module.css';

interface HourlyOeeChartProps {
  // Per-hour OEE factors, keyed "HH:00" — the same map the Hourly table reads.
  oee: Record<string, OeeBreakdown>;
  // Every hour of the shift, so the axis lines up with the Hourly chart.
  hours?: string[];
  // The shift's own factors, shown beside each small chart. null = no data yet.
  shift?: OeeBreakdown | null;
}

const limitLine = {
  id: 'limitLine',
  beforeDatasetsDraw(chart: any, _args: unknown, opts: any) {
    const { ctx, chartArea: { left, right }, scales: { y } } = chart;
    const at = y.getPixelForValue(OEE_LIMIT);
    ctx.save();
    ctx.strokeStyle = opts.color;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(left, at);
    ctx.lineTo(right, at);
    ctx.stroke();
    ctx.fillStyle = opts.color;
    ctx.font = `11px ${chart.options.font.family}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(`Batas ${OEE_LIMIT}%`, right, at + 5);
    ctx.restore();
  },
};

// One factor as a thin line, a dot only on the hours below the limit.
function Spark({ label, values, shift }: { label: string; values: (number | null)[]; shift: string }) {
  const x = (i: number) => ((i + 0.5) / values.length) * 100;
  const points = values.flatMap((v, i) => (v === null ? [] : [{ i, v }]));
  return (
    <div className={styles.spark}>
      <span>{label}</span>
      <div className={styles.plot}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polyline points={points.map(({ i, v }) => `${x(i)},${100 - v}`).join(' ')} />
        </svg>
        {points.filter(({ v }) => v < OEE_LIMIT).map(({ i, v }) => (
          <i key={i} style={{ left: `${x(i)}%`, top: `${100 - v}%` }} />
        ))}
      </div>
      <b>{shift}</b>
    </div>
  );
}

export function HourlyOeeChart({ oee, hours, shift = null }: HourlyOeeChartProps) {
  const series = hourlyOeeSeries(oee);
  const ct = useChartTheme();

  const labels = hours ?? series.hours;
  const at = (key: 'oee' | 'av' | 'pe' | 'rq') => labels.map((h) => {
    const i = series.hours.indexOf(h);
    return i < 0 ? null : series[key][i];
  });
  const values = at('oee');
  const factors = { AV: at('av'), PE: at('pe'), RQ: at('rq') };

  const color = (v: number | null) => (v === null || v >= OEE_LIMIT ? ct.accent : v < 60 ? ct.ng : ct.repair);
  const colors = values.map(color);
  // Only the latest hour and the worst one below the limit carry a number.
  const real = values.filter((v): v is number => v !== null);
  const lastIndex = values.map((v) => v !== null).lastIndexOf(true);
  const worst = Math.min(...real) < OEE_LIMIT ? values.indexOf(Math.min(...real)) : -1;

  return (
    <div className={styles.root}>
      <div className={styles.main}>
        <Chart
          type="line"
          data={{
            labels,
            datasets: [{
              label: 'OEE',
              data: values,
              borderColor: ct.accent,
              borderWidth: 2,
              spanGaps: true,
              pointBackgroundColor: colors,
              pointBorderColor: ct.card,
              pointBorderWidth: 2,
              pointRadius: values.map((v) => (v !== null && v < OEE_LIMIT ? 7 : 6)),
              pointHoverRadius: 8,
            }],
          }}
          plugins={[limitLine]}
          options={{
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            clip: false,
            interaction: { mode: 'index', intersect: false },
            layout: { padding: { top: 10, right: 8 } },
            plugins: {
              legend: { display: false },
              datalabels: {
                display: (c: any) => c.dataIndex === lastIndex || c.dataIndex === worst,
                align: 'right',
                offset: 6,
                color: (c: any) => ((values[c.dataIndex] ?? 100) < 60 ? ct.ng : ct.label),
                font: { size: 12, weight: 500 },
                formatter: (v: number) => `${v}%`,
              },
              tooltip: {
                callbacks: {
                  label: (c: any) => `OEE ${c.parsed.y ?? 0}%`,
                  afterBody: (items: any) => (items[0]
                    ? Object.entries(factors).map(([name, list]) => `${name} ${list[items[0].dataIndex] ?? 0}%`) : []),
                },
              },
              limitLine: { color: ct.tick },
            } as any,
            scales: {
              x: { offset: true, grid: { display: false }, border: { display: false }, ticks: { color: ct.tick, maxRotation: 0 } },
              y: {
                min: 0,
                max: 100,
                border: { display: false },
                grid: { color: ct.grid },
                ticks: { color: ct.tick, stepSize: 20, padding: 8, callback: (v: number | string) => `${v}%` },
              },
            },
          }}
        />
      </div>
      <div className={styles.factors}>
        {Object.entries(factors).map(([name, list]) => (
          <Spark
            key={name} label={name} values={list}
            shift={shift ? `${toPercent(shift[name.toLowerCase() as 'av' | 'pe' | 'rq'])}%` : '—'}
          />
        ))}
      </div>
    </div>
  );
}
