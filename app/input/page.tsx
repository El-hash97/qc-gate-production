'use client';

import { useState, useEffect, useCallback } from 'react';
import { useProductionState } from '@/hooks/useProductionState';
import { useHourlySnapshot } from '@/hooks/useHourlySnapshot';
import { useAutoReset } from '@/hooks/useAutoReset';
import { useDraftValue } from '@/hooks/useDraftValue';
import { useToast } from '@/components/ui/ToastProvider';
import { CounterCard } from '@/components/production/CounterCard';
import { DefectModal } from '@/components/production/DefectModal';
import { RepairModal } from '@/components/production/RepairModal';
import { ResetModal } from '@/components/production/ResetModal';
import { LineStopSection } from '@/components/production/LineStopSection';
import { PicCard } from '@/components/production/PicCard';
import {
  getRates, getAchievementPercent, getProgressPercent,
} from '@/utils/rates';
import { DEFAULT_CYCLE_TIME_SEC } from '@/utils/oee';
import { exportShiftToExcel } from '@/utils/excelExport';
import { todayString } from '@/utils/date';
import { entryDie, takenFlasks } from '@/utils/flask';
import { canonicalType } from '@/utils/typeName';
import {
  SHIFTS, SHIFT_TIMES, PICS, findPic,
} from '@/utils/constants';
import type { OverDimensiDetail, ProductLine, ProductionState } from '@/lib/types';
import { lineGroup, productForLine } from '@/lib/types';
import { useTypesFor } from '@/hooks/useDefectTypes';
import { withShiftHours } from '@/utils/shiftHours';
import type { ShiftTime } from '@/utils/shiftHours';
import styles from './page.module.css';

// Target input + Progress bar + Achievement badge for one product group, sat
// directly above that group's OK/Repair/NG cards (rather than clustered as
// one block above every product, which made it unclear which bar tracked
// which product further down the page).
function TargetBar({
  label, field, progress, achievement,
}: {
  label: string;
  field: ReturnType<typeof useDraftValue<number>>;
  progress: number;
  achievement: number;
}) {
  return (
    <div className={styles.progressStrip}>
      <div className={styles.targetFieldRow}>
        <label className={styles.targetField}>
          <span className={styles.toolbarLabel}>Target</span>
          <input
            type="number" className={`${styles.toolbarInput} ${styles.targetInput}`} min={0}
            value={field.value}
            onChange={field.onChange} onBlur={field.onBlur} onKeyDown={field.onKeyDown}
          />
        </label>
        <span className={styles.targetProduct}>{label}</span>
      </div>
      <div className={styles.progressWrapper}>
        <div className={styles.progressLabel}>
          <span>Progress</span>
          <span>{progress}%</span>
        </div>
        <div className={styles.progressTrack}>
          <div className={styles.progressFill} style={{ width: `${progress}%` }} />
        </div>
      </div>
      <div className={styles.achievementBadge}>Achievement: {achievement}%</div>
    </div>
  );
}

const EMPTY_STATE: ProductionState = {
  date: '', shift: 'Shift Red', shiftTime: '', operator: '', pic: '', target: 0,
  targetBc: 0, targetCam: 0, targetCrank: 0,
  ok1: 0, repair1: 0, ng1: 0, ok2: 0, repair2: 0, ng2: 0,
  ok3: 0, repair3: 0, ng3: 0, ok4: 0, repair4: 0, ng4: 0,
  defectData: {}, repairData: {}, hourlyData: {},
  defectDataShaft: {}, repairDataShaft: {}, hourlyDataShaft: {},
  hourlyDataCam: {}, hourlyDataCrank: {}, hourlyDataBc1: {}, hourlyDataBc2: {},
  entryLogs: [], lineStops: [], savedAt: '',
};

type CounterField = 'ok1' | 'repair1' | 'ng1' | 'ok2' | 'repair2' | 'ng2'
  | 'ok3' | 'repair3' | 'ng3' | 'ok4' | 'repair4' | 'ng4';

type DefectTarget = 'ng1' | 'ng2' | 'ng3' | 'ng4';
type RepairTarget = 'repair1' | 'repair2' | 'repair3' | 'repair4';


// The counter target ('ng3', 'repair1', …) always ends in its line number.
// Lines 1-2 are Block Cylinder; lines 3-4 are Camshaft/Crankshaft. Defect and
// repair tallies (and the Lot/Flask log) are stored per group so the dashboard
// toggle can scope them, and tagged with the line so the log shows the product.
function lineForTarget(target: DefectTarget | RepairTarget): ProductLine {
  return Number(target.slice(-1)) as ProductLine;
}

// Camshaft/Crankshaft record a cavity number in the same slot BC uses for a flask.
function flaskLabelFor(target: DefectTarget | RepairTarget | null): string {
  if (!target) return 'Nomor Flask';
  return lineGroup(lineForTarget(target)) === 'shaft' ? 'Nomor Cavity' : 'Nomor Flask';
}

// BC picks its flask from boxes 1-5; a cavity spec ("1-6", "1,4") stays free text.
function usesFlaskBoxes(target: DefectTarget | RepairTarget | null): boolean {
  return target !== null && lineGroup(lineForTarget(target)) === 'bc';
}

// BC 1TR and BC 2TR can log the No. Die (1-4) of any NG or Repair entry (optional);
// the shaft lines have no such pick (Camshaft's die follows from its cavity).
function usesDieEntry(target: DefectTarget | RepairTarget | null): boolean {
  return target !== null && lineGroup(lineForTarget(target)) === 'bc';
}

// Line 3 is Camshaft: its cavity is picked via TR KAI + No. Die toggles.
function isCamshaft(target: DefectTarget | RepairTarget | null): boolean {
  return target !== null && lineForTarget(target) === 3;
}

export default function InputPage() {
  const { state, updateState, isLoading } = useProductionState();
  const { showToast } = useToast();
  const current = state ?? EMPTY_STATE;
  // Every write merges onto the loaded state. During the very first fetch
  // there is no loaded state and `current` is the all-zero EMPTY_STATE —
  // writing then would POST zeros over the running shift and wipe it. Gate
  // every write (and the whole form) on the initial load being done.
  const ready = !isLoading;
  // Mode sumber CASPER (lib/casperSource.ts): OK/NG/Repair diinput di CASPER, jadi penghitung di sini
  // hanya menampilkan angka CASPER (tanpa tombol +/−) dan snapshot per jam tidak ditulis dari halaman ini (datanya sudah dari CASPER).
  const fromCasper = current.source === 'casper';
  const noWrite = useCallback(() => {}, []);

  useHourlySnapshot(current, fromCasper ? noWrite : updateState);
  useAutoReset();

  useEffect(() => {
    // Auto-fill today's date, but only once the real server state has loaded
    // and it genuinely has none — never on top of EMPTY_STATE.
    if (isLoading || !state || state.date) return;
    updateState({ ...state, date: todayString() });
  }, [isLoading, state, updateState]);

  const [defectTarget, setDefectTarget] = useState<DefectTarget | null>(null);
  const [repairTarget, setRepairTarget] = useState<RepairTarget | null>(null);
  // Built-in list + types added from Master Data, per product and NG/Repair.
  const defectTypes = useTypesFor(defectTarget ? productForLine(lineForTarget(defectTarget)) : 'bc', 'defect');
  const repairTypes = useTypesFor(repairTarget ? productForLine(lineForTarget(repairTarget)) : 'bc', 'repair');
  const [isResetOpen, setResetOpen] = useState(false);

  function commit(patch: Partial<ProductionState>) {
    if (isLoading) return;
    const next = { ...current, ...patch };
    updateState(next);
  }

  function increment(field: CounterField) {
    commit({ [field]: (current[field] ?? 0) + 1 } as Partial<ProductionState>);
  }

  // When pinnedHour is set (manual edit of a previous hour), the input
  // panels show that hour's production only — starting from 0 for an empty
  // hour — so the operator doesn't see the shift's cumulative total while
  // correcting a single hour. Attribution still goes through the global
  // counters + useHourlySnapshot net (total - sumOther), so unpinning
  // (realtime) shows the accumulated shift total including manual hours.
  const isPinned = !!current.pinnedHour;
  const pinnedH = current.pinnedHour ?? '';
  function displayFor(field: CounterField): number {
    if (!isPinned) return (current[field] ?? 0) as number;
    const bc1 = (current as any).hourlyDataBc1?.[pinnedH] as { ok: number; repair: number; ng: number } | undefined;
    const bc2 = (current as any).hourlyDataBc2?.[pinnedH] as { ok: number; repair: number; ng: number } | undefined;
    const cam = (current as any).hourlyDataCam?.[pinnedH] as { ok: number; repair: number; ng: number } | undefined;
    const crank = (current as any).hourlyDataCrank?.[pinnedH] as { ok: number; repair: number; ng: number } | undefined;
    switch (field) {
      case 'ok1': return bc1?.ok ?? 0;
      case 'repair1': return bc1?.repair ?? 0;
      case 'ng1': return bc1?.ng ?? 0;
      case 'ok2': return bc2?.ok ?? 0;
      case 'repair2': return bc2?.repair ?? 0;
      case 'ng2': return bc2?.ng ?? 0;
      case 'ok3': return cam?.ok ?? 0;
      case 'repair3': return cam?.repair ?? 0;
      case 'ng3': return cam?.ng ?? 0;
      case 'ok4': return crank?.ok ?? 0;
      case 'repair4': return crank?.repair ?? 0;
      case 'ng4': return crank?.ng ?? 0;
    }
  }

  function decrement(field: CounterField) {
    const cur = isPinned ? displayFor(field) : (current[field] ?? 0);
    if (cur > 0) {
      commit({ [field]: (current[field] ?? 0) - 1 } as Partial<ProductionState>);
    }
  }

  // Lookup of flasks already entered (NG or Repair) under a lot this shift for
  // the target's own product — BC 1TR and BC 2TR don't block each other.
  // Undefined for Camshaft/Crankshaft, which keep the free-text cavity field.
  function takenFlasksFor(target: DefectTarget | RepairTarget | null) {
    if (!target || !usesFlaskBoxes(target)) return undefined;
    const line = lineForTarget(target);
    return (lot: string) => takenFlasks(current.entryLogs, lot, line);
  }

  function handleSaveDefect(
    typedType: string, qty: number, lot: string, flask: string, pickedDie?: 1 | 2 | 3 | 4, overDimensi?: OverDimensiDetail,
  ) {
    if (!defectTarget) return;
    const line = lineForTarget(defectTarget);
    const group = lineGroup(line);
    const dataKey = group === 'shaft' ? 'defectDataShaft' : 'defectData';
    const currentData = current[dataKey] ?? {};
    // An "Other" name typed in a different case/spacing joins the existing type.
    const defectType = canonicalType(typedType, [...defectTypes, ...Object.keys(currentData)]);
    const die = entryDie(line, flask, pickedDie);
    commit({
      [defectTarget]: (current[defectTarget] ?? 0) + qty,
      [dataKey]: { ...currentData, [defectType]: (currentData[defectType] ?? 0) + qty },
      entryLogs: [
        ...current.entryLogs,
        { kind: 'defect', group, line, type: defectType, qty, lot, flask, ...(die ? { die } : {}), ...(overDimensi ? { overDimensi } : {}) },
      ],
    } as Partial<ProductionState>);
    showToast(`${qty}x ${defectType} ditambahkan`, 'error');
    setDefectTarget(null);
  }

  function handleSaveRepair(
    typedType: string, qty: number, lot: string, flask: string, die?: 1 | 2 | 3 | 4, overDimensi?: OverDimensiDetail,
  ) {
    if (!repairTarget) return;
    const line = lineForTarget(repairTarget);
    const logDie = entryDie(line, flask, die);
    const group = lineGroup(line);
    const dataKey = group === 'shaft' ? 'repairDataShaft' : 'repairData';
    const currentData = current[dataKey] ?? {};
    const repairType = canonicalType(typedType, [...repairTypes, ...Object.keys(currentData)]);
    commit({
      [repairTarget]: (current[repairTarget] ?? 0) + qty,
      [dataKey]: { ...currentData, [repairType]: (currentData[repairType] ?? 0) + qty },
      entryLogs: [
        ...current.entryLogs,
        { kind: 'repair', group, line, type: repairType, qty, lot, flask, ...(logDie ? { die: logDie } : {}), ...(overDimensi ? { overDimensi } : {}) },
      ],
    } as Partial<ProductionState>);
    showToast(`${qty}x ${repairType} ditambahkan`, 'warning');
    setRepairTarget(null);
  }

  // Display counters: realtime = global shift totals, pinned = that hour's snapshot (starts 0)
  const displayCounters: ProductionState = isPinned
    ? {
        ...current,
        ok1: displayFor('ok1'),
        repair1: displayFor('repair1'),
        ng1: displayFor('ng1'),
        ok2: displayFor('ok2'),
        repair2: displayFor('repair2'),
        ng2: displayFor('ng2'),
        ok3: displayFor('ok3'),
        repair3: displayFor('repair3'),
        ng3: displayFor('ng3'),
        ok4: displayFor('ok4'),
        repair4: displayFor('repair4'),
        ng4: displayFor('ng4'),
      }
    : current;

  const rates = getRates(displayCounters);

  // Per-product-group targets. `target` is kept as their sum so the History
  // table, Excel export and the dashboard "Semua" view stay unchanged.
  function commitTarget(patch: { targetBc?: number; targetCam?: number; targetCrank?: number }) {
    const targetBc = patch.targetBc ?? current.targetBc ?? 0;
    const targetCam = patch.targetCam ?? current.targetCam ?? 0;
    const targetCrank = patch.targetCrank ?? current.targetCrank ?? 0;
    commit({ targetBc, targetCam, targetCrank, target: targetBc + targetCam + targetCrank });
  }

  // Free-text toolbar fields commit on blur, not on every keystroke, so the
  // background poll can't overwrite a value mid-edit.
  const operatorField = useDraftValue(current.operator, (value) => commit({ operator: value }), {
    parse: (raw) => raw,
    format: (value) => value,
  });
  const parseTarget = {
    parse: (raw: string) => {
      const n = parseInt(raw, 10);
      return Number.isNaN(n) ? 0 : Math.max(0, n);
    },
    format: (value: number) => String(value),
  };
  // Cycle time drives the OEE availability factor on the dashboard: an hour
  // yields 3600 / ct pieces. Blank or nonsensical input falls back to the
  // default rather than dividing production by zero.
  const parseCycleTime = {
    parse: (raw: string) => {
      const n = parseInt(raw, 10);
      return Number.isNaN(n) || n <= 0 ? DEFAULT_CYCLE_TIME_SEC : n;
    },
    format: (value: number) => String(value),
  };
  const cycleTime = current.cycleTimeBc || DEFAULT_CYCLE_TIME_SEC;
  const cycleTimeField = useDraftValue(cycleTime, (v) => commit({ cycleTimeBc: v }), parseCycleTime);

  const targetBcField = useDraftValue(current.targetBc ?? 0, (v) => commitTarget({ targetBc: v }), parseTarget);
  const targetCamField = useDraftValue(current.targetCam ?? 0, (v) => commitTarget({ targetCam: v }), parseTarget);
  const targetCrankField = useDraftValue(current.targetCrank ?? 0, (v) => commitTarget({ targetCrank: v }), parseTarget);

  const bcProgress = getProgressPercent(displayCounters, current.targetBc ?? 0, 'bc');
  const bcAchievement = getAchievementPercent(displayCounters, current.targetBc ?? 0, 'bc');
  const camProgress = getProgressPercent(displayCounters, current.targetCam ?? 0, 3);
  const camAchievement = getAchievementPercent(displayCounters, current.targetCam ?? 0, 3);
  const crankProgress = getProgressPercent(displayCounters, current.targetCrank ?? 0, 4);
  const crankAchievement = getAchievementPercent(displayCounters, current.targetCrank ?? 0, 4);

  // Block the whole form until the running shift has loaded — otherwise the
  // first click/keystroke would write EMPTY_STATE over live data.
  if (!ready) {
    return <main className={styles.page}><p className={styles.loading}>Memuat data shift…</p></main>;
  }

  return (
    <main className={styles.page}>
      {current.pinnedHour && (
        <div className={styles.pinnedBanner} role="status">
          Input diarahkan ke jam {current.pinnedHour}, bukan jam real-time. Matikan dari tabel Hourly di Dashboard jika sudah selesai.
        </div>
      )}
      <div className={styles.topRow}>
      {current.pic && <PicCard pic={current.pic} />}
      <div className={styles.toolbar}>
        <label className={styles.toolbarGroup}>
          <span className={styles.toolbarLabel}>PIC</span>
          <select
            className={styles.toolbarSelect}
            value={current.pic ?? ''}
            disabled={fromCasper}
            onChange={(event) => {
              const p = findPic(event.target.value);
              commit(p ? { pic: p.key, shift: p.shift } : { pic: '' });
            }}
          >
            <option value="">Pilih PIC</option>
            {PICS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.name} ({p.shift.replace('Shift ', '').toUpperCase()})
              </option>
            ))}
          </select>
        </label>
        <label className={styles.toolbarGroup}>
          <span className={styles.toolbarLabel}>Tanggal</span>
          <input
            type="date"
            className={styles.toolbarInput}
            value={current.date}
            disabled={fromCasper}
            onChange={(event) => commit({ date: event.target.value })}
          />
        </label>
        <label className={styles.toolbarGroup}>
          <span className={styles.toolbarLabel}>Operator</span>
          <input
            className={styles.toolbarInput}
            value={operatorField.value}
            disabled={fromCasper}
            onChange={operatorField.onChange}
            onBlur={operatorField.onBlur}
            onKeyDown={operatorField.onKeyDown}
            placeholder="Nama Operator"
          />
        </label>
        <label className={styles.toolbarGroup}>
          <span className={styles.toolbarLabel}>Shift</span>
          <select
            className={styles.toolbarSelect}
            value={current.shift}
            disabled={fromCasper}
            onChange={(event) => commit({ shift: event.target.value })}
          >
            {SHIFTS.map((shift) => <option key={shift} value={shift}>{shift}</option>)}
          </select>
        </label>
        <label className={styles.toolbarGroup}>
          <span className={styles.toolbarLabel}>Time</span>
          <select
            className={styles.toolbarSelect}
            value={current.shiftTime ?? ''}
            disabled={fromCasper}
            onChange={(event) => {
              if (isLoading) return;
              const v = event.target.value as ShiftTime | '';
              if (v === 'day' || v === 'night') {
                updateState(withShiftHours(current, v));
              } else {
                commit({ shiftTime: '' });
              }
            }}
          >
            <option value="">Pilih Time</option>
            {SHIFT_TIMES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <label className={styles.toolbarGroup}>
          {/* One cycle time drives all three products: Camshaft and Crankshaft
              capacities derive from it by mould ratio (see the dashboard for
              what that implies per hour). */}
          <span className={styles.toolbarLabel}>CT B/C</span>
          <input
            type="number"
            min={1}
            className={`${styles.toolbarInput} ${styles.targetInput}`}
            value={cycleTimeField.value}
            onChange={cycleTimeField.onChange}
            onBlur={cycleTimeField.onBlur}
            onKeyDown={cycleTimeField.onKeyDown}
          />
        </label>
      </div>
      </div>

      <section className={styles.productSection}>
        {fromCasper && (
          <div role="note" style={{ margin: '0 0 16px', padding: '12px 16px', borderRadius: 10, background: '#eef2ff', color: '#3730a3', border: '1px solid #c7d2fe', fontSize: 14, fontWeight: 600 }}>
            OK / NG / Repair, tanggal, shift, PIC, dan operator terisi otomatis dari CASPER (QC Gate 2 Input dan Finishing Cam/Crank). Yang diisi di halaman ini hanya target, CT, dan line stop.
          </div>
        )}
        {/* BC 1TR and BC 2TR share one target (see per-group-targets), so their
            combined bar sits once above both card rows rather than repeating. */}
        <TargetBar label="BC (1TR + 2TR)" field={targetBcField} progress={bcProgress} achievement={bcAchievement} />
        <div className={styles.productSubGroup}>
          <h2 className={styles.productHeaderBc1}>BC 1TR</h2>
          <div className={styles.counterGrid}>
            <CounterCard readOnly={fromCasper} label="OK" variant="ok" value={displayFor('ok1')} onIncrement={() => increment('ok1')} onDecrement={() => decrement('ok1')} />
            <CounterCard readOnly={fromCasper} label="Repair" variant="repair" value={displayFor('repair1')} onIncrement={() => setRepairTarget('repair1')} onDecrement={() => decrement('repair1')} />
            <CounterCard readOnly={fromCasper} label="NG" variant="ng" value={displayFor('ng1')} onIncrement={() => setDefectTarget('ng1')} onDecrement={() => decrement('ng1')} />
          </div>
        </div>
        <div className={styles.productSubGroup}>
          <h2 className={styles.productHeaderBc2}>BC 2TR</h2>
          <div className={styles.counterGrid}>
            <CounterCard readOnly={fromCasper} label="OK" variant="ok" value={displayFor('ok2')} onIncrement={() => increment('ok2')} onDecrement={() => decrement('ok2')} />
            <CounterCard readOnly={fromCasper} label="Repair" variant="repair" value={displayFor('repair2')} onIncrement={() => setRepairTarget('repair2')} onDecrement={() => decrement('repair2')} />
            <CounterCard readOnly={fromCasper} label="NG" variant="ng" value={displayFor('ng2')} onIncrement={() => setDefectTarget('ng2')} onDecrement={() => decrement('ng2')} />
          </div>
        </div>
      </section>

      <section className={styles.productSection}>
        <h2 className={styles.productHeaderCamshaft}>Camshaft</h2>
        <TargetBar label="Camshaft" field={targetCamField} progress={camProgress} achievement={camAchievement} />
        <div className={styles.counterGrid}>
          <CounterCard readOnly={fromCasper} label="OK" variant="ok" value={displayFor('ok3')} onIncrement={() => increment('ok3')} onDecrement={() => decrement('ok3')} />
          <CounterCard readOnly={fromCasper} label="Repair" variant="repair" value={displayFor('repair3')} onIncrement={() => setRepairTarget('repair3')} onDecrement={() => decrement('repair3')} />
          <CounterCard readOnly={fromCasper} label="NG" variant="ng" value={displayFor('ng3')} onIncrement={() => setDefectTarget('ng3')} onDecrement={() => decrement('ng3')} />
        </div>
      </section>

      <section className={styles.productSection}>
        <h2 className={styles.productHeaderCrankshaft}>Crankshaft</h2>
        <TargetBar label="Crankshaft" field={targetCrankField} progress={crankProgress} achievement={crankAchievement} />
        <div className={styles.counterGrid}>
          <CounterCard readOnly={fromCasper} label="OK" variant="ok" value={displayFor('ok4')} onIncrement={() => increment('ok4')} onDecrement={() => decrement('ok4')} />
          <CounterCard readOnly={fromCasper} label="Repair" variant="repair" value={displayFor('repair4')} onIncrement={() => setRepairTarget('repair4')} onDecrement={() => decrement('repair4')} />
          <CounterCard readOnly={fromCasper} label="NG" variant="ng" value={displayFor('ng4')} onIncrement={() => setDefectTarget('ng4')} onDecrement={() => decrement('ng4')} />
        </div>
      </section>

      <div className={styles.rateStrip}>
        <span>OK Rate: {rates.okRate}%</span>
        <span>Repair Rate: {rates.repairRate}%</span>
        <span>NG Rate: {rates.ngRate}%</span>
      </div>

      <LineStopSection
        stops={current.lineStops ?? []}
        onChange={(lineStops) => commit({ lineStops })}
      />

      <div className={styles.actionBar}>
        <button type="button" className={styles.btnSuccess} onClick={() => exportShiftToExcel(current)}>
          Save Data
        </button>
        <button type="button" className={styles.btnDanger} onClick={() => setResetOpen(true)}>Reset</button>
      </div>

      <DefectModal
        isOpen={defectTarget !== null}
        onClose={() => setDefectTarget(null)}
        onSave={handleSaveDefect}
        types={defectTypes}
        flaskLabel={flaskLabelFor(defectTarget)}
        takenFlasks={takenFlasksFor(defectTarget)}
        cavityPicker={isCamshaft(defectTarget)}
        dieEntry={usesDieEntry(defectTarget)}
      />
      <RepairModal
        isOpen={repairTarget !== null}
        onClose={() => setRepairTarget(null)}
        onSave={handleSaveRepair}
        types={repairTypes}
        flaskLabel={flaskLabelFor(repairTarget)}
        takenFlasks={takenFlasksFor(repairTarget)}
        cavityPicker={isCamshaft(repairTarget)}
        dieEntry={usesDieEntry(repairTarget)}
      />
      <ResetModal isOpen={isResetOpen} onClose={() => setResetOpen(false)} />
    </main>
  );
}
