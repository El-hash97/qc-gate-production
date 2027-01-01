import {
  Chart as ChartJS,
  BarElement,
  BarController,
  LineElement,
  LineController,
  PointElement,
  CategoryScale,
  LinearScale,
  Tooltip,
} from 'chart.js';
import ChartDataLabels from 'chartjs-plugin-datalabels';

ChartJS.register(
  BarElement,
  BarController,
  LineElement,
  LineController,
  PointElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  ChartDataLabels,
);
ChartJS.defaults.font.size = 11;

// Dark tooltip in both themes, so it stands off the card.
Object.assign(ChartJS.defaults.plugins.tooltip, {
  backgroundColor: '#16181d',
  titleColor: '#ffffff',
  bodyColor: '#d5d9e0',
  footerColor: '#ffffff',
  borderColor: '#434b5a',
  borderWidth: 1,
  padding: 12,
  cornerRadius: 8,
  boxPadding: 6,
  usePointStyle: true,
});

// Chart.js canvases keep their on-screen pixel size when the page switches to
// the print stylesheet, so they overflow the (narrower) print columns. Resize
// every live chart to its container once the print layout is applied, and
// again afterwards to restore the screen size. (Chart.js v3+ dropped the
// built-in handling — this is the documented replacement.)
if (typeof window !== 'undefined') {
  // next/font loads Inter under a generated family name; take it from the page.
  ChartJS.defaults.font.family = getComputedStyle(document.body).fontFamily || 'sans-serif';
  const resizeAllCharts = () => {
    for (const id in ChartJS.instances) ChartJS.instances[id].resize();
  };
  window.addEventListener('beforeprint', resizeAllCharts);
  window.addEventListener('afterprint', resizeAllCharts);
}
