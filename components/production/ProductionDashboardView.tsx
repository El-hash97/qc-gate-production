'use client';

import { useMemo, useState } from 'react';
import { ProductionChart } from '@/components/production/ProductionChart';
import { ParetoChart } from '@/components/production/ParetoChart';
import { HourlyChart } from '@/components/production/HourlyChart';
import { HourlyTable } from '@/components/production/HourlyTable';
import { HourlyOeeChart } from '@/components/production/HourlyOeeChart';
import { DefectHeatmap } from '@/components/production/DefectHeatmap';
import { LotDefectChart } from '@/components/production/LotDefectChart';
import { DefectRepairSummary } from '@/components/production/DefectRepairSummary';
import { EntryLogList } from '@/components/production/EntryLogList';
import { LineStopTable } from '@/components/production/LineStopTable';
import { OeeCard } from '@/components/production/OeeCard';
import { PicCard } from '@/components/production/PicCard';
import { LineParetoChart } from '@/components/production/LineParetoChart';
import { RepairSuspectPanel } from '@/components/production/RepairSuspectPanel';
import { useDefectLines } from '@/hooks/useDefectLines';
import { paretoByLine } from '@/utils/defectLines';
import { useTheme } from '@/hooks/useTheme';
import { useDashboardSettings } from '@/hooks/useDashboardSettings';
import { useToast } from '@/components/ui/ToastProvider';
import { findPic } from '@/utils/constants';
import { exportShiftToExcel } from '@/utils/excelExport';
import {
  getOkTotal, getRepairTotal, getNgTotal, getWaitTotal, getGrandTotal, getRates,
  getAchievementPercent, getProgressPercent, mergeCounts, mergeHourly,
} from '@/utils/rates';
import {
  DEFAULT_CYCLE_TIME_SEC, productCycleTime, hourCapacity, windowMinutes, workedMinutesInHour,
  hourlyOee, avMinutesByHour, peMinutesByHour, lineStopsByHour, shiftOee,
} from '@/utils/oee';
import { hoursForShiftTime } from '@/utils/shiftHours';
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
  // Live connection status for the on-screen status row's right column
  // (date/operator/shift + this). Omitted for a historical record, which
  // falls back to a centered 2-column layout — the same one the print
  // stylesheet already uses to drop this column from the report.
  connectionStatus?: 'online' | 'syncing' | 'offline';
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
  onHourlyWindowChange, onPinHour, onEditLog, hasPhoto, onPhotoBarClick, connectionStatus,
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

  const reportPic = findPic(state.pic);
  const editableHourly = view !== 'all' && onHourlyWindowChange !== undefined;

  return (
    <div className={styles.container}>
      <div className={styles.printHeader} aria-hidden="true">
        <h1>Laporan Harian Produksi</h1>
        <div className={styles.printMeta}>
          <span>Tanggal: {state.date || '—'}</span>
          <span>Shift: {state.shift}</span>
          <span>Operator: {state.operator || '—'}</span>
          {reportPic && <span>PIC: {reportPic.name}</span>}
          <span>Produk: {REPORT_LABEL[view]}</span>
          {printedAt && <span>Dicetak: {printedAt}</span>}
        </div>
      </div>

      {/* Three fixed grid columns (see .statusBar) so the OEE card's position
          never depends on the width of the PIC card or the connection text —
          "Real-time Connected" / "Syncing…" / "Disconnected" all differ in
          length, and the OEE card must not shift when that text changes. */}
      <div className={connectionStatus ? styles.statusBar : `${styles.statusBar} ${styles.statusBarNoRight}`}>
        <div className={styles.statusLeft}>
          {state.pic && <PicCard pic={state.pic} />}
        </div>
        <div className={styles.oeeSlot}>
          {oeeShift && (
            <OeeCard
              oee={oeeShift}
              cycleTime={cycleTime}
              captionOverride={view === 'all' ? '' : undefined}
            />
          )}
        </div>
        {connectionStatus && (
          <span className={styles.statusRight}>
            <span>{state.date || '—'}</span>
            <span>{state.operator || 'Belum ada operator'}</span>
            <span>{state.shift}</span>
            <span className={connectionStatus === 'offline' ? styles.statusOffline : styles.statusOnline}>
              {connectionStatus === 'offline' ? 'Disconnected' : connectionStatus === 'syncing' ? 'Syncing…' : 'Real-time Connected'}
            </span>
          </span>
        )}
      </div>

      <div className={styles.toggleRow}>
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
        <div className={styles.exportActions}>
          <button type="button" className={styles.exportBtn} onClick={handleExport} disabled={downloading}>
            {exportMode === 'download' ? (downloading ? 'Menyiapkan PDF…' : 'Download PDF') : 'Export PDF'}
          </button>
          <button type="button" className={styles.exportBtn} onClick={() => exportShiftToExcel(state)}>
            Download Excel
          </button>
        </div>
      </div>

      {fromCasper && state.sourceError && (
        <div className={styles.sourceError} role="alert">Data CASPER tidak bisa dibaca ({state.sourceError}). Angka produksi sementara kosong.</div>
      )}

      <div className={`${styles.kpiRow} ${fromCasper ? styles.kpiRow5 : ''}`}>
        <div className={`${styles.kpiCard} ${styles.kpiTotal}`}>
          <div className={styles.kpiLabel}>Total Produksi</div>
          <div className={styles.kpiValue}>{total}</div>
          <div className={styles.kpiPct}>{achievement}% dari target</div>
        </div>
        <div className={`${styles.kpiCard} ${styles.kpiOk}`}>
          <div className={styles.kpiLabel}>OK</div>
          <div className={styles.kpiValue}>{ok}</div>
          <div className={styles.kpiPct}>{rates.okRate}%</div>
        </div>
        <div className={`${styles.kpiCard} ${styles.kpiRepair}`}>
          <div className={styles.kpiLabel}>Repair</div>
          <div className={styles.kpiValue}>{repair}</div>
          <div className={styles.kpiPct}>{rates.repairRate}%</div>
        </div>
        <div className={`${styles.kpiCard} ${styles.kpiNg}`}>
          <div className={styles.kpiLabel}>NG</div>
          <div className={styles.kpiValue}>{ng}</div>
          <div className={styles.kpiPct}>{rates.ngRate}%</div>
        </div>
        {fromCasper && (
          <div className={`${styles.kpiCard} ${styles.kpiWait}`}>
            <div className={styles.kpiLabel}>Wait Judgement</div>
            <div className={styles.kpiValue}>{wait}</div>
            <div className={styles.kpiPct}>{waitRate}%</div>
          </div>
        )}
      </div>

      <div className={styles.progressStrip}>
        <div style={{ flex: 1 }}>
          <div className={styles.progressLabel}><span>Progress</span><span>{progress}%</span></div>
          <div className={styles.progressTrack}><div className={styles.progressFill} style={{ width: `${progress}%` }} /></div>
        </div>
        <div className={styles.achievementBadge}>Achievement: {achievement}%</div>
      </div>

      {/* Per-product breakdown — always the 3 groups, active view highlighted. */}
      <section className={`${styles.panel} ${styles.breakdownPanel}`}>
        <div className={styles.panelTitle}>Rincian per produk</div>
        <div className={styles.breakdownScroll}>
          <table className={styles.breakdownTable}>
            <thead>
              <tr>
                <th>Produk</th><th>Total</th><th>OK</th><th>NG</th><th>Repair</th>{fromCasper && <th>Wait</th>}<th>OK Rate</th>
              </tr>
            </thead>
            <tbody>
              {productBreakdown.map((row) => (
                <tr key={row.view} className={view === row.view ? styles.breakdownActive : undefined}>
                  <td>{row.label}</td>
                  <td>{row.total}</td>
                  <td>{row.ok}</td>
                  <td className={styles.breakdownNg}>{row.ng}</td>
                  <td className={styles.breakdownRepair}>{row.repair}</td>
                  {fromCasper && <td className={styles.breakdownWait}>{row.wait}</td>}
                  <td>{row.okRate}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className={styles.bento}>
        {!hidden.has('distribution') && (
          <section className={`${styles.panel} ${styles.spanDonut} ${styles.hTrend}`}>
            <div className={styles.panelTitle}>Production Distribution</div>
            <div className={styles.panelBody}><ProductionChart ok={ok} repair={repair} ng={ng} /></div>
          </section>
        )}

        {!hidden.has('hourlyChart') && (
          <section className={`${styles.panel} ${styles.spanHero} ${styles.hTrend}`}>
            <div className={styles.panelTitle}>Hourly Production</div>
            <div className={styles.panelBody}>
              {/* The Plan line is the formula plan per hour — B/C only (elsewhere
                  there's no cycle time), so hourlyPlan is undefined and no line shows. */}
              <HourlyChart hourlyData={hourlyData} hourlyTarget={hourlyPlan} />
            </div>
          </section>
        )}

        {/* Fills the top row's remaining 3 columns; spans the full width in print. */}
        {!hidden.has('lineStop') && (
          <section className={`${styles.panel} ${styles.spanList} ${styles.hTrend} ${styles.lineStopPanel}`}>
            <div className={styles.panelTitle}>Line Stop</div>
            <div className={styles.scrollBody}><LineStopTable stops={lineStops} now={now} /></div>
          </section>
        )}

        {!hidden.has('hourlyTable') && (
          <section className={`${styles.panel} ${styles.spanFull} ${styles.hPareto}`}>
            <div className={styles.panelTitle}>Hourly (Tabel)</div>
            <div className={styles.scrollBody}>
              <HourlyTable
                hourlyData={hourlyData}
                hourlyWindow={hourlyWindow}
                hourlyPlan={hourlyPlan}
                lineStopsByHour={stopsByHour}
                editable={editableHourly}
                onWindowChange={onHourlyWindowChange}
                pinnedHour={state.pinnedHour}
                onPinHour={editableHourly ? onPinHour : undefined}
                oee={oeeByHour}
              />
            </div>
          </section>
        )}

        {oeeByHour && !hidden.has('oeeChart') && (
          <section className={`${styles.panel} ${styles.spanFull} ${styles.hPareto}`}>
            <div className={styles.panelTitle}>OEE per Jam</div>
            <div className={styles.panelBody}><HourlyOeeChart oee={oeeByHour} /></div>
          </section>
        )}

        {!hidden.has('paretoNg') && (
          <section className={`${styles.panel} ${styles.spanHalf} ${styles.hPareto}`}>
            <div className={styles.panelTitle}>Pareto Defect (NG)</div>
            <div className={styles.panelBody}>
              <ParetoChart
                data={defectData}
                hasPhoto={photoGroup && hasPhoto ? (defectType) => hasPhoto(photoGroup, 'ng', defectType) : undefined}
                onBarClick={photoGroup && onPhotoBarClick ? (defectType) => onPhotoBarClick('ng', defectType) : undefined}
              />
            </div>
          </section>
        )}

        {!hidden.has('paretoRepair') && (
          <section className={`${styles.panel} ${styles.spanHalf} ${styles.hPareto}`}>
            <div className={styles.panelTitle}>Pareto Repair</div>
            <div className={styles.panelBody}>
              <ParetoChart
                data={repairData}
                hasPhoto={photoGroup && hasPhoto ? (defectType) => hasPhoto(photoGroup, 'repair', defectType) : undefined}
                onBarClick={photoGroup && onPhotoBarClick ? (defectType) => onPhotoBarClick('repair', defectType) : undefined}
              />
            </div>
          </section>
        )}

        {!hidden.has('lineDefect') && (
          <section className={`${styles.panel} ${styles.spanHalf} ${styles.hPareto}`}>
            <div className={styles.panelTitle}>Pareto Defect per Line</div>
            <div className={styles.panelBody}>
              <LineParetoChart bars={paretoByLine(defectData, defectLineMappings, defectProduct)} />
            </div>
          </section>
        )}

        {!hidden.has('defectDetails') && (
          <section className={`${styles.panel} ${styles.spanList} ${styles.hDetail}`}>
            <div className={styles.scrollBody}>
              <DefectRepairSummary title="Defect Details" data={defectData} mappings={defectLineMappings} product={defectProduct} />
            </div>
          </section>
        )}

        {!hidden.has('repairDetails') && (
          <section className={`${styles.panel} ${styles.spanList} ${styles.hDetail}`}>
            <div className={styles.scrollBody}>
              <DefectRepairSummary title="Repair Details" data={repairData} mappings={defectLineMappings} product={defectProduct} />
            </div>
          </section>
        )}

        {!hidden.has('heatmap') && (
          <section className={`${styles.panel} ${styles.spanHalf} ${styles.hDetail}`}>
            <div className={styles.panelTitle}>
              {view === 'all' ? 'Flask / Cavity × Defect' : isShaftLine ? 'Cavity × Defect' : 'Flask × Defect'}
            </div>
            <div className={styles.panelBody}>
              <DefectHeatmap
                logs={entryLogs}
                variant={view === 'all' ? 'both' : isShaftLine ? 'cavity' : 'flask'}
              />
            </div>
          </section>
        )}

        {!hidden.has('lotDefect') && (
          <section className={`${styles.panel} ${styles.spanHalf} ${styles.hLog}`}>
            <div className={styles.panelTitle}>Lot × Defect</div>
            <div className={styles.panelBody}><LotDefectChart logs={entryLogs} /></div>
          </section>
        )}

        {!hidden.has('repairSuspect') && (
          <section className={`${styles.panel} ${styles.spanFull} ${styles.hSuspect}`}>
            <RepairSuspectPanel logs={entryLogs} mappings={defectLineMappings} product={defectProduct} />
          </section>
        )}

        {/* Last row: the log, sharing it with the Over Dimensi Pareto in the BC
            and All views (Over Dimensi is BC-only, so shaft views keep the log full). */}
        {!hidden.has('entryLog') && (
          <section className={`${styles.panel} ${showOverDimensi ? styles.spanHalf : styles.spanFull} ${styles.hLog}`}>
            <div className={styles.scrollBody}>
              <EntryLogList title={isShaftLine ? 'Lot / Cavity Log' : 'Lot / Flask Log'} logs={entryLogs} onEdit={onEditLog} />
            </div>
          </section>
        )}

        {showOverDimensi && (
          <section className={`${styles.panel} ${hidden.has('entryLog') ? styles.spanFull : styles.spanHalf} ${styles.hLog}`}>
            <div className={`${styles.panelTitle} ${styles.panelTitleRow}`}>
              <span>Pareto Over Dimensi per Die</span>
              <div className={styles.miniToggle} role="group" aria-label="Over Dimensi NG atau Repair">
                {(['defect', 'repair'] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    className={overDimensiKind === kind ? styles.miniToggleActive : styles.miniToggleButton}
                    aria-pressed={overDimensiKind === kind}
                    onClick={() => setOverDimensiKind(kind)}
                  >
                    {kind === 'defect' ? 'NG' : 'Repair'}
                  </button>
                ))}
              </div>
            </div>
            <div className={styles.panelBody}>
              <ParetoChart
                data={overDimensiByDie(entryLogs, overDimensiKind)}
                tooltipDetail={(die) => overDimensiCombos(entryLogs, overDimensiKind)[die] ?? []}
              />
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
