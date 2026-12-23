import { sql } from './db';
import { DEFAULT_CYCLE_TIME_SEC } from '@/utils/oee';
import type { EntryLog, HourlySnapshot, HourWindow, LineStop, ProductionState } from './types';
import { isCasperSource, withCasperData } from './casperSource';

interface ProductionStateRow {
  date: string;
  shift: string;
  shift_time?: string;
  operator: string;
  pic?: string;
  target: number;
  target_bc?: number;
  target_cam?: number;
  target_crank?: number;
  ok1: number;
  repair1: number;
  ng1: number;
  ok2: number;
  repair2: number;
  ng2: number;
  ok3?: number;
  repair3?: number;
  ng3?: number;
  ok4?: number;
  repair4?: number;
  ng4?: number;
  defect_data: Record<string, number>;
  repair_data: Record<string, number>;
  hourly_data: Record<string, HourlySnapshot>;
  defect_data_shaft?: Record<string, number>;
  repair_data_shaft?: Record<string, number>;
  hourly_data_shaft?: Record<string, HourlySnapshot>;
  hourly_data_cam?: Record<string, HourlySnapshot>;
  hourly_data_crank?: Record<string, HourlySnapshot>;
  hourly_data_bc1?: Record<string, HourlySnapshot>;
  hourly_data_bc2?: Record<string, HourlySnapshot>;
  hourly_target_bc?: Record<string, number>;
  hourly_target_cam?: Record<string, number>;
  hourly_target_crank?: Record<string, number>;
  hourly_window?: Record<string, HourWindow>;
  cycle_time_bc?: number;
  entry_logs: EntryLog[];
  line_stops?: LineStop[];
  pinned_hour?: string;
  saved_at: string;
}

function rowToState(row: ProductionStateRow): ProductionState {
  return {
    date: row.date,
    shift: row.shift,
    shiftTime: (row.shift_time as ProductionState['shiftTime']) ?? '',
    operator: row.operator,
    pic: row.pic ?? '',
    target: row.target,
    targetBc: row.target_bc ?? 0,
    targetCam: row.target_cam ?? 0,
    targetCrank: row.target_crank ?? 0,
    ok1: row.ok1,
    repair1: row.repair1,
    ng1: row.ng1,
    ok2: row.ok2,
    repair2: row.repair2,
    ng2: row.ng2,
    ok3: row.ok3 ?? 0,
    repair3: row.repair3 ?? 0,
    ng3: row.ng3 ?? 0,
    ok4: row.ok4 ?? 0,
    repair4: row.repair4 ?? 0,
    ng4: row.ng4 ?? 0,
    defectData: row.defect_data ?? {},
    repairData: row.repair_data ?? {},
    hourlyData: row.hourly_data ?? {},
    defectDataShaft: row.defect_data_shaft ?? {},
    repairDataShaft: row.repair_data_shaft ?? {},
    hourlyDataShaft: row.hourly_data_shaft ?? {},
    hourlyDataCam: row.hourly_data_cam ?? {},
    hourlyDataCrank: row.hourly_data_crank ?? {},
    hourlyDataBc1: (row as any).hourly_data_bc1 ?? {},
    hourlyDataBc2: (row as any).hourly_data_bc2 ?? {},
    hourlyTargetBc: row.hourly_target_bc ?? {},
    hourlyTargetCam: row.hourly_target_cam ?? {},
    hourlyTargetCrank: row.hourly_target_crank ?? {},
    hourlyWindow: row.hourly_window ?? {},
    cycleTimeBc: row.cycle_time_bc || DEFAULT_CYCLE_TIME_SEC,
    entryLogs: row.entry_logs ?? [],
    lineStops: row.line_stops ?? [],
    pinnedHour: row.pinned_hour ?? '',
    savedAt: row.saved_at,
  };
}

export async function getProductionState(at: Date = new Date()): Promise<ProductionState | null> {
  const rows = (await sql`SELECT * FROM production_state WHERE id = 1`) as ProductionStateRow[];
  const row = rows[0];
  if (!row) return null;
  const state = rowToState(row);
  // Mode sumber CASPER: angka produksi dari CASPER, sisanya (target, line stop, PIC, ...) dari database ini
  return isCasperSource() ? withCasperData(state, at) : state;
}

const COUNTER_FIELDS = [
  'ok1', 'repair1', 'ng1', 'ok2', 'repair2', 'ng2',
  'ok3', 'repair3', 'ng3', 'ok4', 'repair4', 'ng4',
] as const;

export async function saveProductionState(state: Partial<ProductionState>): Promise<void> {
  for (const field of COUNTER_FIELDS) {
    const value = state[field];
    if (value !== undefined && value < 0) {
      throw new Error('Counter values cannot be negative');
    }
  }

  await sql`
    UPDATE production_state SET
      date = ${state.date ?? ''},
      shift = ${state.shift ?? 'Shift Red'},
      shift_time = ${state.shiftTime ?? ''},
      operator = ${state.operator ?? ''},
      pic = ${state.pic ?? ''},
      target = ${state.target ?? 0},
      target_bc = ${state.targetBc ?? 0},
      target_cam = ${state.targetCam ?? 0},
      target_crank = ${state.targetCrank ?? 0},
      ok1 = ${state.ok1 ?? 0},
      repair1 = ${state.repair1 ?? 0},
      ng1 = ${state.ng1 ?? 0},
      ok2 = ${state.ok2 ?? 0},
      repair2 = ${state.repair2 ?? 0},
      ng2 = ${state.ng2 ?? 0},
      ok3 = ${state.ok3 ?? 0},
      repair3 = ${state.repair3 ?? 0},
      ng3 = ${state.ng3 ?? 0},
      ok4 = ${state.ok4 ?? 0},
      repair4 = ${state.repair4 ?? 0},
      ng4 = ${state.ng4 ?? 0},
      defect_data = ${JSON.stringify(state.defectData ?? {})}::jsonb,
      repair_data = ${JSON.stringify(state.repairData ?? {})}::jsonb,
      hourly_data = ${JSON.stringify(state.hourlyData ?? {})}::jsonb,
      defect_data_shaft = ${JSON.stringify(state.defectDataShaft ?? {})}::jsonb,
      repair_data_shaft = ${JSON.stringify(state.repairDataShaft ?? {})}::jsonb,
      hourly_data_shaft = ${JSON.stringify(state.hourlyDataShaft ?? {})}::jsonb,
      hourly_data_cam = ${JSON.stringify(state.hourlyDataCam ?? {})}::jsonb,
      hourly_data_crank = ${JSON.stringify(state.hourlyDataCrank ?? {})}::jsonb,
      hourly_data_bc1 = ${JSON.stringify((state as any).hourlyDataBc1 ?? {})}::jsonb,
      hourly_data_bc2 = ${JSON.stringify((state as any).hourlyDataBc2 ?? {})}::jsonb,
      hourly_target_bc = ${JSON.stringify(state.hourlyTargetBc ?? {})}::jsonb,
      hourly_target_cam = ${JSON.stringify(state.hourlyTargetCam ?? {})}::jsonb,
      hourly_target_crank = ${JSON.stringify(state.hourlyTargetCrank ?? {})}::jsonb,
      hourly_window = ${JSON.stringify(state.hourlyWindow ?? {})}::jsonb,
      cycle_time_bc = ${state.cycleTimeBc || DEFAULT_CYCLE_TIME_SEC},
      entry_logs = ${JSON.stringify(state.entryLogs ?? [])}::jsonb,
      line_stops = ${JSON.stringify(state.lineStops ?? [])}::jsonb,
      pinned_hour = ${state.pinnedHour ?? ''},
      saved_at = now()
    WHERE id = 1
  `;
}
