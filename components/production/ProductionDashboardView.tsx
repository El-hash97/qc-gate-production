'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { ParetoChart } from '@/components/production/ParetoChart';
import { HourlyChart } from '@/components/production/HourlyChart';
import { HourlyTable } from '@/components/production/HourlyTable';
import { HourlyOeeChart } from '@/components/production/HourlyOeeChart';
import { DefectHeatmap } from '@/components/production/DefectHeatmap';
import { LotDefectChart } from '@/components/production/LotDefectChart';
import { EntryLogList } from '@/components/production/EntryLogList';
import { LineStopTable } from '@/components/production/LineStopTable';
import { OeeCard } from '@/components/production/OeeCard';
import { EmptyState, Skeleton, type EmptyInfo } from '@/components/production/ChartState';
import { LineParetoChart } from '@/components/production/LineParetoChart';
import { RepairSuspectPanel } from '@/components/production/RepairSuspectPanel';
import { useDefectLines } from '@/hooks/useDefectLines';
import { paretoByLine } from '@/utils/defectLines';
import { useTheme } from '@/hooks/useTheme';
import { useDashboardSettings } from '@/hooks/useDashboardSettings';
import { useToast } from '@/components/ui/ToastProvider';
import { findPic, OVER_DIMENSI } from '@/utils/constants';
import { hhmmNow } from '@/utils/lineStop';
import { exportShiftToExcel } from '@/utils/excelExport';
import {
  getOkTotal, getRepairTotal, getNgTotal, getWaitTotal, getGrandTotal, getRates,
  getAchievementPercent, getProgressPercent, mergeCounts, mergeHourly,
} from '@/utils/rates';
import {
  DEFAULT_CYCLE_TIME_SEC, productCycleTime, hourCapacity, windowMinutes, workedMinutesInHour,
  hourlyOee, avMinutesByHour, peMinutesByHour, lineStopsByHour, shiftOee, formatCycleTime,
} from '@/utils/oee';
import { hoursForShiftTime } from '@/utils/shiftHours';
import { sortHourKeys } from '@/utils/hourOrder';
import { overDimensiByDie, overDimensiCombos } from '@/utils/charts';
import type { OeeBreakdown } from '@/utils/oee';
import type { EntryLog, HourWindow, ProductionState } from '@/lib/types';
import type { PhotoChartType, PhotoGroup } from '@/lib/defectPhotos';
import styles from './ProductionDashboardView.module.css';

export type DashboardView = 'all' | 'bc' | 'camshaft' | 'crankshaft';

const VIEW_OPTIONS: { value: DashboardView; label: string }[] = [
  { value: 'all', label: 'Semua' },
  { value: 'bc', label: 'B/C' },
  { value: 'camshaft', label: 'Camshaft' },
  { value: 'crankshaft', label: 'Crankshaft' },
];

// Product label spelled out for the printed report header (and reused by
// callers, e.g. the Dashboard's defect-photo modal title).
export const REPORT_LABEL: Record<DashboardView, string> = {
  all: 'Semua Produk',
  bc: 'BC 1TR + BC 2TR',
  camshaft: 'Camshaft',
  crankshaft: 'Crankshaft',
};

// Camshaft = line 3, Crankshaft = line 4. Their defect/repair tallies share
// one stored bucket (defectDataShaft), so per-product breakdowns are summed
// from the line-tagged entry logs instead.
const LINE_FOR: Record<'camshaft' | 'crankshaft', 3 | 4> = { camshaft: 3, crankshaft: 4 };

function bucketByLine(logs: EntryLog[], line: 3 | 4, kind: 'defect' | 'repair'): Record<string, number> {
  const out: Record<string, number> = {};
  for (const log of logs) {
    if (log.line === line && log.kind === kind) out[log.type] = (out[log.type] ?? 0) + log.qty;
  }
  return out;
}

// Live screen only. 'loading' = first load, 'stale' = connection lost but the
// last data is still on screen, 'offline' = connection lost with nothing loaded.
export type ConnectionStatus = 'online' | 'loading' | 'stale' | 'offline';

// One panel: title on the left, legend / total / toggle on the right.
function Panel({ title, side, className = '', children }: { title: string; side?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`${styles.panel} ${className}`}>
      <div className={styles.panelHead}><h2 className={styles.panelTitle}>{title}</h2>{side}</div>
      {children}
    </section>
  );
}

function Legend({ items }: { items: [label: string, mark: string][] }) {
  return <ul className={styles.legend}>{items.map(([label, mark]) => <li key={label} data-mark={mark}>{label}</li>)}</ul>;
}

function DownloadIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 4v11M7 11l5 5 5-5M4 20h16" />
    </svg>
  );
}

// 40 ticks, 2.5% each. The gradient spans the filled ticks only.
function ProgressTicks({ percent, label }: { percent: number; label: string }) {
  const filled = percent > 0 ? Math.max(1, Math.round(percent / 2.5)) : 0;
  return (
    <div className={styles.ticks} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
      <span style={{ width: `${(filled / 40) * 100}%` }} />
    </div>
  );
}

export interface ProductionDashboardViewProps {
  state: ProductionState;
  view: DashboardView;
  onViewChange: (view: DashboardView) => void;
  // A ticking clock for a live, still-running shift — the hour it falls in
  // counts only its elapsed minutes toward OEE. `null` for a finished shift
  // (a saved history record): every recorded hour counts as fully worked,
  // nothing is "currently running".
  now: Date | null;
  // Hourly window editing — omitted (the default) renders every hour
  // read-only, correct for a finished/archived shift. The live Dashboard
  // passes this only once the viewer is logged in.
  onHourlyWindowChange?: (hour: string, win: HourWindow) => void;
  // Manual hour-pin toggle — omitted (the default) hides the toggle, same
  // gate as onHourlyWindowChange (the live Dashboard passes it once logged in).
  onPinHour?: (hour: string) => void;
  // Login only: ✎ per Lot/Flask Log row to correct an entry.
  onEditLog?: (log: EntryLog) => void;
  // Defect-photo click-through — live-only (see useDefectPhotos), omitted
  // for a historical record since a photo isn't tied to a saved shift.
  hasPhoto?: (group: PhotoGroup, chartType: PhotoChartType, defectType: string) => boolean;
  onPhotoBarClick?: (chartType: PhotoChartType, defectType: string) => void;
  // Omitted for a historical record and the printed report: no status pill,
  // no retry, no loading skeleton.
  connectionStatus?: ConnectionStatus;
  // When the data on screen was last read (ms), for the 'stale' banner.
  lastUpdated?: number;
  onRetry?: () => void;
  // 'print' (default): the legacy window.print()-based "Export PDF".
  // 'download' shows "Download PDF" instead, which fetches an
  // already-rendered .pdf file from `downloadPdfUrl`
  // (see app/api/history/[id]/pdf and app/api/dashboard/pdf — a
  // headless-browser print of this same view, so the layout is guaranteed
  // identical to the print export, unlike an in-browser screenshot) and
  // saves it with no print dialog.
  exportMode?: 'print' | 'download';
  downloadPdfUrl?: string;
}

export function ProductionDashboardView({
  state, view, onViewChange, now,
  onHourlyWindowChange, onPinHour, onEditLog, hasPhoto, onPhotoBarClick, connectionStatus, lastUpdated, onRetry,
  exportMode = 'print', downloadPdfUrl,
}: ProductionDashboardViewProps) {
  const { theme, setTheme } = useTheme();
  const { showToast } = useToast();
  const [printedAt, setPrintedAt] = useState('');
  const [downloading, setDownloading] = useState(false);
  const { hidden } = useDashboardSettings();
  const { mappings: defectLineMappings } = useDefectLines();

  const isShaftLine = view === 'camshaft' || view === 'crankshaft';
  const showOverDimensi = !isShaftLine && !hidden.has('overDimensi');
  const [overDimensiKind, setOverDimensiKind] = useState<'defect' | 'repair'>('defect');
  // Defect photos are per product group + chart type + defect name — "Semua"
  // mixes 3 groups' data so it has no slot of its own; the Pareto bars aren't clickable there.
  const photoGroup: PhotoGroup | null = view === 'all' ? null : view;
  // Scope passed to the rate helpers: undefined = all, 'bc' = lines 1-2,
  // 3/4 = a single shaft line.
  const scope = view === 'all' ? undefined : view === 'bc' ? 'bc' : LINE_FOR[view];
  // Same scoping for the suspect-defect-line master data: each product maps
  // defects to different source lines, so the Pareto-by-line chart and the
  // Details hints only use the active view's mappings ('Semua' uses all).
  const defectProduct = view === 'all' ? undefined : view;

  const ok = getOkTotal(state, scope);
  const repair = getRepairTotal(state, scope);
  const ng = getNgTotal(state, scope);
  // Wait For Judgement: hanya ada di mode sumber CASPER (lib/casperSource.ts); manual selalu 0 dan kartunya tidak tampil.
  const wait = getWaitTotal(state, scope);
  const fromCasper = state.source === 'casper';
  const rates = getRates(state, scope);
  const total = getGrandTotal(state, scope);
  const waitRate = total === 0 ? 0 : Math.round((wait / total) * 100);
  // "Semua" measures against the whole-shift target; each scoped view uses that
  // product group's own target (see the split Target fields on the Input page).
  const scopedTarget = view === 'all' ? state.target
    : view === 'bc' ? (state.targetBc ?? 0)
    : view === 'camshaft' ? (state.targetCam ?? 0)
    : (state.targetCrank ?? 0);
  const achievement = getAchievementPercent(state, scopedTarget, scope);
  const progress = getProgressPercent(state, scopedTarget, scope);

  // "Rincian per produk" table: OK/NG/Repair per product group with a
  // one-decimal OK rate (getRates rounds to whole percent).
  const productBreakdown = (['bc', 'camshaft', 'crankshaft'] as const).map((v) => {
    const sc = v === 'bc' ? 'bc' : LINE_FOR[v];
    const pOk = getOkTotal(state, sc);
    const pNg = getNgTotal(state, sc);
    const pRepair = getRepairTotal(state, sc);
    const pWait = getWaitTotal(state, sc);
    const total = getGrandTotal(state, sc);
    const okRate = total === 0 ? '—' : `${((pOk / total) * 100).toFixed(1).replace('.', ',')}%`;
    return { view: v, label: VIEW_OPTIONS.find((o) => o.value === v)!.label, ok: pOk, ng: pNg, repair: pRepair, wait: pWait, total, okRate };
  });

  // Memoised so an unchanged background poll (react-query keeps the same
  // `state` reference via structural sharing) doesn't hand the charts a new
  // object every 3s and make them redraw.
  const defectData = useMemo(() => (
    view === 'bc' ? state.defectData
      : isShaftLine ? bucketByLine(state.entryLogs, LINE_FOR[view], 'defect')
      : mergeCounts(state.defectData, state.defectDataShaft)
  ), [view, isShaftLine, state.defectData, state.defectDataShaft, state.entryLogs]);
  const repairData = useMemo(() => (
    view === 'bc' ? state.repairData
      : isShaftLine ? bucketByLine(state.entryLogs, LINE_FOR[view], 'repair')
      : mergeCounts(state.repairData, state.repairDataShaft)
  ), [view, isShaftLine, state.repairData, state.repairDataShaft, state.entryLogs]);
  const hourlyData = useMemo(() => {
    // B/C, Camshaft, Crankshaft: show full shift timeline (Day/Night prefilled).
    if (view !== 'all') {
      const base = view === 'bc' ? state.hourlyData
        : view === 'camshaft' ? (state.hourlyDataCam ?? {})
        : (state.hourlyDataCrank ?? {});
      const periodHours = hoursForShiftTime(state.shiftTime);
      if (periodHours.length === 0) return base;
      const filled: Record<string, typeof base[string]> = { ...base };
      for (const h of periodHours) if (!filled[h]) filled[h] = { ok: 0, repair: 0, ng: 0 };
      return filled;
    }
    // Semua: only hours with actual production or a line stop — avoids 13 empty
    // zero rows when camshaft/crankshaft only run 1-2 specific hours.
    const merged = mergeHourly(state.hourlyData, state.hourlyDataShaft);
    const byHour = lineStopsByHour(state.lineStops, now);
    const filtered: typeof merged = {};
    for (const [hour, snap] of Object.entries(merged)) {
      const total = snap.ok + snap.repair + snap.ng;
      if (total > 0 || (byHour[hour]?.length ?? 0) > 0) filtered[hour] = snap;
    }
    return filtered;
  }, [view, state.hourlyData, state.hourlyDataShaft, state.hourlyDataCam, state.hourlyDataCrank, state.shiftTime, state.lineStops, now]);
  const entryLogs = useMemo(() => {
    if (view === 'all') return state.entryLogs;
    if (view === 'bc') return state.entryLogs.filter((log) => (log.group ?? 'bc') === 'bc');
    return state.entryLogs.filter((log) => log.line === LINE_FOR[view]);
  }, [view, state.entryLogs]);

  // Worked window per hour ("HH:00" -> {start,end}). Plant-wide — a break hits
  // every line — so all views share the one map; each per-group view can edit it.
  const hourlyWindow = useMemo(() => state.hourlyWindow ?? {}, [state.hourlyWindow]);

  const lineStops = state.lineStops ?? [];
  // Keyed on state.lineStops itself (not the `?? []` fallback, a fresh array
  // every render) so an unchanged poll doesn't recompute it.
  const stopsByHour = useMemo(() => lineStopsByHour(state.lineStops, now), [state.lineStops, now]);

  // OEE needs a cycle time to measure availability against. The B/C cycle time
  // drives every product (Camshaft and Crankshaft derive theirs from it by
  // mould ratio). "Semua" now shows a combined OEE — AV/PE from plant-wide
  // stops and RQ from total OK / total produced across BC + Camshaft +
  // Crankshaft (weighted, not averaged), so the card reflects plant-wide quality.
  const cycleTime = productCycleTime(
    view === 'all' ? 'bc' : view,
    state.cycleTimeBc || DEFAULT_CYCLE_TIME_SEC,
  );

  // Plan per hour = pieces the worked window allows at the cycle time:
  // round(3600/ct * windowMinutes/60), so a full hour at 50 s is 72 pcs and a
  // 45-minute window is 54. "Semua" has no Plan — camshaft/crankshaft only run
  // 1-2 specific hours, so a combined 720 pcs plan would be misleading; show
  // only AV/PE/RQ/OEE there.
  const hourlyPlan = useMemo(() => {
    if (view === 'all') return undefined;
    const capacity = hourCapacity(cycleTime);
    const out: Record<string, number> = {};
    for (const hour of Object.keys(hourlyData)) {
      out[hour] = Math.round(capacity * windowMinutes(hour, hourlyWindow) / 60);
    }
    return out;
  }, [view, hourlyData, hourlyWindow, cycleTime]);

  // Only hours that have been touched (production >0 or a line stop overlapping it)
  // count toward OEE. Untouched future hours stay grey in the table and are
  // excluded from the shift OEE so they don't drag 0% into the average.
  const touchedHours = useMemo(() => {
    const out = new Set<string>();
    for (const [hour, snap] of Object.entries(hourlyData)) {
      const total = snap.ok + snap.repair + snap.ng;
      if (total > 0 || (stopsByHour[hour]?.length ?? 0) > 0) out.add(hour);
    }
    return out;
  }, [hourlyData, stopsByHour]);

  const oeeByHour = useMemo(() => {
    const avByHour = avMinutesByHour(state.lineStops, now);
    const peByHour = peMinutesByHour(state.lineStops, now);
    const out: Record<string, OeeBreakdown> = {};
    for (const [hour, snapshot] of Object.entries(hourlyData)) {
      if (!touchedHours.has(hour)) continue;
      const elapsed = workedMinutesInHour(hour, hourlyWindow, now);
      out[hour] = hourlyOee(snapshot, avByHour[hour] ?? 0, peByHour[hour] ?? 0, elapsed);
    }
    return out;
  }, [hourlyData, hourlyWindow, state.lineStops, now, touchedHours]);

  const oeeShift = useMemo(() => {
    const filtered: Record<string, typeof hourlyData[string]> = {};
    for (const [hour, snap] of Object.entries(hourlyData)) {
      if (touchedHours.has(hour)) filtered[hour] = snap;
    }
    return shiftOee(filtered, state.lineStops, now, hourlyWindow);
  }, [hourlyData, touchedHours, hourlyWindow, state.lineStops, now]);

  // Export the current view as a PDF via the browser's print-to-PDF. Chart
  // canvases can't be recoloured by the print stylesheet, so force the light
  // palette first, let the charts redraw, print, then restore the theme.
  function handlePrintPdf() {
    setPrintedAt(new Date().toLocaleString('id-ID'));
    const previous = theme;
    if (previous !== 'light') setTheme('light');
    window.setTimeout(() => {
      window.print();
      if (previous !== 'light') setTheme(previous);
    }, 300);
  }

  // Downloads a real .pdf file — no print dialog, unlike handlePrintPdf
  // above. `downloadPdfUrl` (app/api/history/[id]/pdf or
  // app/api/dashboard/pdf) is a headless-browser print of this exact
  // view/record, done server-side, so the PDF is guaranteed to look like the print export — a client-side DOM screenshot
  // can't reliably reproduce this app's CSS Grid layout the way a real
  // browser's print engine does. Fetched as a blob (rather than a plain
  // navigation) so a failure surfaces as a toast instead of a broken tab,
  // and so the button can show a pending state while the server renders it.
  async function handleDownloadPdf() {
    if (!downloadPdfUrl || downloading) return;
    setDownloading(true);
    try {
      const res = await fetch(downloadPdfUrl);
      if (!res.ok) {
        // The API route answers failures as JSON ({ error }), so surface its
        // message instead of a generic one — otherwise a server-side failure
        // (e.g. the headless browser in production) is indistinguishable
        // from a network error on the client.
        let detail = '';
        try {
          const body = typeof res.json === 'function' ? await res.json() : null;
          if (body && typeof body.error === 'string') detail = body.error;
        } catch {
          // Non-JSON error body — fall back to the generic message below.
        }
        throw new Error(detail || 'Gagal membuat PDF');
      }
      const blob = await res.blob();
      const disposition = res.headers?.get?.('Content-Disposition') ?? '';
      const fromHeader = /filename="?([^";]+)"?/i.exec(disposition)?.[1]?.trim();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fromHeader || 'QC_Gate.pdf';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membuat PDF', 'error');
    } finally {
      setDownloading(false);
    }
  }

  const handleExport = exportMode === 'download' ? handleDownloadPdf : handlePrintPdf;

  const pic = findPic(state.pic);
  const editableHourly = view !== 'all' && onHourlyWindowChange !== undefined;

  // --- What each panel shows when there is nothing to plot ---
  const loading = connectionStatus === 'loading';
  const sourceFailed = fromCasper && !!state.sourceError;
  // The production numbers aren't known: dashes, never a 0 that reads as real.
  const unreadable = sourceFailed || connectionStatus === 'offline';
  const judged = ok + repair + ng;
  const num = (n: number) => (unreadable ? '—' : n.toLocaleString('id-ID'));
  const rate = (n: number) => (unreadable || total === 0 ? '—' : `${n}%`);
  // `before` = nothing produced yet; `none` = produced, and this list is empty.
  const empty = (before: Omit<EmptyInfo, 'icon'>, none?: EmptyInfo) => (
    <EmptyState
      {...(unreadable ? { icon: 'off' as const, title: 'Data tidak terbaca', sub: connectionStatus && 'Mencoba lagi otomatis' }
        : total > 0 && none ? none
        : { icon: 'chart' as const, ...before })}
    />
  );
  const clean = (title: string): EmptyInfo => ({ icon: 'check', title, sub: `Dari ${judged.toLocaleString('id-ID')} pcs diperiksa` });
  const beforeDefect = { title: 'Belum ada produksi', sub: 'Jenis defect muncul setelah input' };
  const beforeRepair = { title: 'Belum ada produksi', sub: 'Jenis repair muncul setelah input' };
  // A count without its details is a gap in the record, never a clean shift:
  // CASPER has no lot, flask or die per entry.
  const gap = (title: string, sub: string): EmptyInfo => ({ icon: 'chart', title, sub });
  const cleanEntries = (title: string) => (ng + repair > 0
    ? gap('Rincian entri tidak tercatat', `${ng + repair} pcs NG / Repair tanpa rincian`) : clean(title));
  const matrixEmpty = (what: string) => empty({ title: 'Belum ada produksi', sub: 'Muncul setelah input pertama' },
    entryLogs.length > 0 ? gap(`Nomor ${what} tidak tercatat`, `${entryLogs.length} entri tanpa nomor ${what}`) : cleanEntries('Tidak ada defect'));
  const overDimensiPcs = (overDimensiKind === 'defect' ? defectData : repairData)[OVER_DIMENSI] ?? 0;
  const dieRecorded = entryLogs.some((log) => log.kind === 'repair' && log.die);

  const shownOee = unreadable ? {} : oeeByHour;
  const shiftFactors = unreadable || touchedHours.size === 0 ? null : oeeShift;
  const runningHour = now ? `${String(now.getHours()).padStart(2, '0')}:00` : undefined;
  const ongoing = now ? lineStops.filter((s) => !s.end).length : 0;
  const slotName = view === 'all' ? 'Flask / Cavity' : isShaftLine ? 'Cavity' : 'Flask';
  const shiftTime = state.shiftTime === 'day' ? 'Siang' : state.shiftTime === 'night' ? 'Malam' : '';
  const status = connectionStatus && (loading ? 'loading' : connectionStatus !== 'online' ? 'lost' : sourceFailed ? 'partial' : 'live');
  const heatLegend = <Legend items={[['1', 'heat1'], ['2', 'heat2'], ['3+ pcs', 'heat3']]} />;
  const photoProps = (chartType: PhotoChartType) => ({
    hasPhoto: photoGroup && hasPhoto ? (type: string) => hasPhoto(photoGroup, chartType, type) : undefined,
    onBarClick: photoGroup && onPhotoBarClick ? (type: string) => onPhotoBarClick(chartType, type) : undefined,
  });

  return (
    <div className={styles.container} aria-busy={loading}>
      <div className={styles.printHeader} aria-hidden="true">
        {pic && <img src={pic.photo} alt="" />}
        <div>
          <h1>Laporan Harian Produksi</h1>
          <div className={styles.printMeta}>
            <span>Tanggal: {state.date || '—'}</span>
            <span>Shift: {state.shift}</span>
            <span>Operator: {state.operator || '—'}</span>
            {pic && <span>PIC: {pic.name}</span>}
            <span>Produk: {REPORT_LABEL[view]}</span>
            {printedAt && <span>Dicetak: {printedAt}</span>}
          </div>
        </div>
      </div>

      <div className={styles.toolbar}>
        <div className={styles.viewToggle} role="group" aria-label="Filter produk">
          {VIEW_OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={view === option.value ? styles.viewButtonActive : styles.viewButton}
              aria-pressed={view === option.value}
              onClick={() => onViewChange(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <div className={styles.shift}>
          {pic && <img className={styles.avatar} src={pic.photo} alt="" />}
          {pic && <b title="Group Leader">{pic.name}</b>}
          {[state.operator || (state.date && 'Belum ada operator'), state.date && state.shift, shiftTime, state.date]
            .filter(Boolean).map((text) => <span key={text}>{text}</span>)}
        </div>
        <div className={styles.actions}>
          {status && (
            <span className={styles.status} data-status={status} role="status">
              {{ loading: 'Memuat', lost: 'Terputus', partial: 'Sebagian', live: 'Langsung' }[status]}
            </span>
          )}
          <button
            type="button" className={styles.exportBtn} onClick={handleExport} disabled={downloading}
            aria-label={downloading ? undefined : exportMode === 'download' ? 'Download PDF' : 'Export PDF'}
          >
            {downloading ? 'Menyiapkan PDF…' : <><DownloadIcon />PDF</>}
          </button>
          <button type="button" className={styles.exportBtn} onClick={() => exportShiftToExcel(state)} aria-label="Download Excel">
            <DownloadIcon />Excel
          </button>
        </div>
      </div>

      {(connectionStatus === 'stale' || connectionStatus === 'offline') ? (
        <div className={styles.banner} data-tone="ng" role="alert">
          <span>
            {connectionStatus === 'offline' ? 'Koneksi terputus, data belum termuat'
              : `Koneksi terputus${lastUpdated ? `, menampilkan data ${hhmmNow(new Date(lastUpdated))}` : ''}`}
          </span>
          {onRetry && <button type="button" onClick={onRetry}>Muat ulang</button>}
        </div>
      ) : sourceFailed && (
        <div className={styles.banner} data-tone="repair" role="alert">
          <span>Data CASPER tidak terbaca, angka produksi kosong sementara <small>({state.sourceError})</small></span>
          {onRetry && <button type="button" onClick={onRetry}>Coba lagi</button>}
        </div>
      )}

      {loading ? (
        <div className={styles.kpiRow}>
          <div className={styles.kpiCard}><div className={styles.kpiLabel}>Total Produksi</div><i className={styles.bone} /><ProgressTicks percent={0} label="Memuat" /></div>
          <div className={styles.kpiCounts}>
            {['OK', 'Repair', 'NG'].map((l) => (
              <div key={l} className={styles.kpiCard}><div className={styles.kpiLabel} data-mark={l.toLowerCase()}>{l}</div><i className={styles.bone} /></div>
            ))}
          </div>
          <div className={styles.kpiCard}><div className={styles.kpiLabel}>OEE</div><i className={styles.bone} /></div>
        </div>
      ) : (
        <div className={styles.kpiRow}>
          <div className={styles.kpiCard}>
            <div className={styles.kpiLabel}>Total Produksi</div>
            <div className={styles.totalRow}>
              <span className={styles.total}>{num(total)}</span>
              <span className={styles.target}>/ {scopedTarget > 0 ? scopedTarget.toLocaleString('id-ID') : '—'} pcs</span>
              <span className={styles.achievement}>{unreadable || scopedTarget <= 0 ? '—' : `${achievement}%`}</span>
            </div>
            <ProgressTicks percent={unreadable ? 0 : progress} label="Progres terhadap target" />
          </div>
          <div className={styles.kpiCounts}>
            {([['OK', 'ok', ok, rates.okRate], ['Repair', 'repair', repair, rates.repairRate], ['NG', 'ng', ng, rates.ngRate],
              ...(fromCasper ? [['Wait', 'wait', wait, waitRate]] : [])] as [string, string, number, number][]).map(([label, mark, value, pct]) => (
              <div key={mark} className={styles.kpiCard}>
                <div className={styles.kpiLabel} data-mark={mark}>{label}</div>
                <div className={styles.kpiValue}>{num(value)}</div>
                <div className={styles.kpiPct}>{rate(pct)}</div>
              </div>
            ))}
          </div>
          <OeeCard
            oee={shiftFactors}
            caption={view === 'all' ? undefined : `CT ${formatCycleTime(cycleTime)} dtk · ${Math.round(hourCapacity(cycleTime))} pcs/jam`}
          />
        </div>
      )}

      <div className={styles.row}>
        {!hidden.has('hourlyChart') && (
          <Panel
            title="Hourly Production" className={`${styles.wide} ${styles.hTrend}`}
            side={<Legend items={[['OK', 'ok'], ['Repair', 'repair'], ['NG', 'ng'], ...(hourlyPlan ? [['Plan', 'plan'] as [string, string]] : [])]} />}
          >
            <div className={styles.panelBody}>
              {loading ? <Skeleton bars /> : (
                <>
                  <HourlyChart hourlyData={hourlyData} hourlyTarget={unreadable ? undefined : hourlyPlan} runningHour={runningHour} wait={wait} />
                  {judged === 0 && empty({ title: 'Belum ada produksi', sub: hourlyPlan && 'Garis putus = rencana per jam' })}
                </>
              )}
            </div>
          </Panel>
        )}
        {!hidden.has('lineStop') && (
          <Panel
            title="Line Stop" className={`${styles.narrow} ${styles.hTrend} ${styles.lineStop}`}
            side={ongoing > 0 && <span className={styles.chipNg}>{ongoing} berjalan</span>}
          >
            <div className={styles.panelBody}>
              {loading ? <Skeleton />
                : connectionStatus === 'offline' ? empty({ title: '' })
                : <LineStopTable stops={lineStops} now={now} clean={!unreadable && total > 0} />}
            </div>
          </Panel>
        )}
      </div>

      {!hidden.has('hourlyTable') && (
        <Panel title="Hourly (Tabel)">
          <div className={styles.scrollX}>
            {loading ? <Skeleton /> : Object.keys(hourlyData).length === 0 ? (
              <div className={styles.emptySlot}>{empty({ title: 'Belum ada produksi', sub: 'Jam muncul setelah input pertama' })}</div>
            ) : (
              <HourlyTable
                hourlyData={hourlyData}
                hourlyWindow={hourlyWindow}
                hourlyPlan={hourlyPlan}
                lineStopsByHour={stopsByHour}
                editable={editableHourly}
                onWindowChange={onHourlyWindowChange}
                pinnedHour={state.pinnedHour}
                onPinHour={editableHourly ? onPinHour : undefined}
                oee={shownOee}
                runningHour={runningHour}
              />
            )}
          </div>
        </Panel>
      )}

      <div className={styles.row}>
        {!hidden.has('oeeChart') && (
          <Panel title="OEE per Jam" className={`${styles.wide} ${styles.hOee}`}>
            <div className={styles.panelBody}>
              {loading ? <Skeleton /> : (
                <>
                  <HourlyOeeChart oee={shownOee} hours={sortHourKeys(Object.keys(hourlyData))} shift={shiftFactors} />
                  {shiftFactors === null && empty({ title: 'Belum ada OEE', sub: 'Dihitung setelah jam pertama' })}
                </>
              )}
            </div>
          </Panel>
        )}
        {/* Always the 3 groups, whichever one is being viewed. */}
        <Panel title="Rincian per Produk" className={styles.narrow}>
          {loading ? <Skeleton /> : (
            <table className={styles.breakdown}>
              <thead>
                <tr>
                  <td /><th>Total</th><th>OK</th><th>NG</th><th>Repair</th>{fromCasper && <th>Wait</th>}<th>OK rate</th>
                </tr>
              </thead>
              {productBreakdown.map((row) => {
                const parts = ([['ok', row.ok], ['repair', row.repair], ['ng', row.ng], ['wait', row.wait]] as const).filter(([, n]) => n > 0);
                return (
                  <tbody key={row.view} className={row.total === 0 ? styles.breakdownZero : undefined} aria-current={view === row.view || undefined}>
                    <tr>
                      <th scope="row">{row.label}</th>
                      <td>{num(row.total)}</td><td>{num(row.ok)}</td><td>{num(row.ng)}</td><td>{num(row.repair)}</td>
                      {fromCasper && <td>{num(row.wait)}</td>}
                      <td>{unreadable ? '—' : row.okRate}</td>
                    </tr>
                    <tr aria-hidden="true">
                      <td colSpan={7}>
                        <div className={parts.length ? styles.split : styles.splitEmpty}>
                          {parts.map(([mark, n]) => <i key={mark} data-mark={mark} style={{ flexGrow: n }} />)}
                        </div>
                      </td>
                    </tr>
                  </tbody>
                );
              })}
            </table>
          )}
        </Panel>
      </div>

      <div className={styles.row}>
        {!hidden.has('paretoNg') && (
          <Panel title="Pareto Defect (NG)" className={`${styles.narrow} ${styles.hPareto}`} side={total > 0 && !unreadable && <span className={styles.sideNote}>{num(ng)} pcs</span>}>
            <div className={styles.scrollBody}>
              {loading ? <Skeleton /> : (
                <ParetoChart
                  data={defectData} mappings={defectLineMappings} product={defectProduct} {...photoProps('ng')}
                  empty={empty(beforeDefect, ng > 0 ? gap('Jenis defect tidak tercatat', `${ng} pcs NG tanpa jenis`) : clean('Tidak ada NG'))}
                />
              )}
            </div>
          </Panel>
        )}
        {!hidden.has('paretoRepair') && (
          <Panel title="Pareto Repair" className={`${styles.narrow} ${styles.hPareto}`} side={total > 0 && !unreadable && <span className={styles.sideNote}>{num(repair)} pcs</span>}>
            <div className={styles.scrollBody}>
              {loading ? <Skeleton /> : (
                <ParetoChart
                  tone="repair" data={repairData} mappings={defectLineMappings} product={defectProduct} {...photoProps('repair')}
                  empty={empty(beforeRepair, repair > 0 ? gap('Jenis repair tidak tercatat', `${repair} pcs repair tanpa jenis`) : clean('Tidak ada repair'))}
                />
              )}
            </div>
          </Panel>
        )}
        {!hidden.has('lineDefect') && (
          <Panel title="Pareto Defect per Line" className={`${styles.narrow} ${styles.hPareto}`}>
            <div className={styles.scrollBody}>
              {loading ? <Skeleton />
                : ng === 0 ? empty(beforeDefect, clean('Tidak ada NG'))
                : <LineParetoChart bars={paretoByLine(defectData, defectLineMappings, defectProduct)} />}
            </div>
          </Panel>
        )}
      </div>

      <div className={styles.row}>
        {!hidden.has('heatmap') && (
          <Panel title={`${slotName} × Defect`} className={`${styles.narrow} ${styles.hMatrix}`} side={heatLegend}>
            <div className={styles.scrollBody}>
              {loading ? <Skeleton /> : (
                <DefectHeatmap
                  logs={entryLogs}
                  variant={view === 'all' ? 'both' : isShaftLine ? 'cavity' : 'flask'}
                  empty={matrixEmpty(slotName.toLowerCase())}
                />
              )}
            </div>
          </Panel>
        )}
        {!hidden.has('lotDefect') && (
          <Panel title="Lot × Defect" className={`${styles.narrow} ${styles.hMatrix}`} side={heatLegend}>
            <div className={styles.scrollBody}>
              {loading ? <Skeleton /> : <LotDefectChart logs={entryLogs} empty={matrixEmpty('lot')} />}
            </div>
          </Panel>
        )}
      </div>

      {!hidden.has('repairSuspect') && (
        <Panel title="Suspect Repair Berulang">
          {loading ? <Skeleton /> : (
            <RepairSuspectPanel
              logs={entryLogs} mappings={defectLineMappings} product={defectProduct}
              empty={empty({ title: 'Belum ada produksi' }, repair > 0 && !dieRecorded
                ? gap('Belum bisa dideteksi', 'Repair tercatat tanpa No. Die')
                : { icon: 'check', title: 'Belum ada repair berulang di shift ini' })}
            />
          )}
        </Panel>
      )}

      {/* Over Dimensi is BC-only, so on the shaft views the log takes the full row. */}
      <div className={styles.row}>
        {!hidden.has('entryLog') && (
          <Panel
            title={isShaftLine ? 'Lot / Cavity Log' : 'Lot / Flask Log'} className={`${styles.wide} ${styles.hLog}`}
            side={entryLogs.length > 0 && <span className={styles.sideNote}>{entryLogs.length} entri</span>}
          >
            <div className={styles.scrollBody}>
              {loading ? <Skeleton />
                : entryLogs.length === 0 ? empty({ title: 'Belum ada entri', sub: 'Muncul setelah input NG atau Repair' }, cleanEntries('Tidak ada NG atau repair'))
                : <EntryLogList logs={entryLogs} onEdit={onEditLog} />}
            </div>
          </Panel>
        )}
        {showOverDimensi && (
          <Panel
            title="Pareto Over Dimensi per Die" className={`${styles.narrow} ${styles.hLog}`}
            side={(
              <div className={styles.miniToggle} role="group" aria-label="Over Dimensi NG atau Repair">
                {(['defect', 'repair'] as const).map((kind) => (
                  <button key={kind} type="button" aria-pressed={overDimensiKind === kind} onClick={() => setOverDimensiKind(kind)}>
                    {kind === 'defect' ? 'NG' : 'Repair'}
                  </button>
                ))}
              </div>
            )}
          >
            <div className={styles.scrollBody}>
              {loading ? <Skeleton /> : (
                <ParetoChart
                  tone={overDimensiKind === 'defect' ? 'ng' : 'repair'}
                  data={overDimensiByDie(entryLogs, overDimensiKind)}
                  detail={(die) => overDimensiCombos(entryLogs, overDimensiKind)[die] ?? []}
                  empty={empty(beforeDefect, overDimensiPcs > 0
                    ? gap('No. Die tidak tercatat', `${overDimensiPcs} pcs Over Dimensi tanpa die`) : clean('Tidak ada Over Dimensi'))}
                />
              )}
            </div>
          </Panel>
        )}
      </div>
    </div>
  );
}
